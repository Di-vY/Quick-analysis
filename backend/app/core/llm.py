import json
import logging
import os
import re
from typing import Any
import httpx
from app.config import settings
from app.core.db import dataset_manager
from app.core.prompts import SYSTEM_ANALYST_PROMPT, SYNTHESIS_PROMPT, SQL_FIX_PROMPT
from app.models.schemas import ChatResponse, ChartSpec, DatasetSummary, InvestigationStep

logger = logging.getLogger(__name__)

# Ordered by highest reliability and lowest latency (verified 200 OK)
FALLBACK_MODELS = [
    "gemini-3.6-flash",
    "gemini-3.5-flash",
    "gemini-3.8-flash",
]


class LLMAnalystEngine:
    """Handles LLM interaction, SQL generation, self-healing execution, and chart formulation."""

    def _get_api_key(self) -> str:
        api_key = settings.GEMINI_API_KEY or os.getenv("GEMINI_API_KEY", "")
        if not api_key:
            raise ValueError("GEMINI_API_KEY is not configured. Please set it in backend/.env")
        return api_key

    def _clean_json_response(self, text: str) -> str:
        """Strip markdown fences if present."""
        text = text.strip()
        match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text)
        if match:
            return match.group(1).strip()
        # Extract first {...} block if extra text is present
        brace_match = re.search(r"(\{[\s\S]*\})", text)
        if brace_match:
            return brace_match.group(1).strip()
        return text

    def _call_gemini_with_fallback(self, contents: str, system_instruction: str = None) -> str:
        """Calls Gemini REST API directly via httpx for fast model failover without 45s tenacity stalls."""
        api_key = self._get_api_key()
        models_to_try = [settings.GEMINI_MODEL] + [
            m for m in FALLBACK_MODELS if m != settings.GEMINI_MODEL
        ]
        last_error = None

        full_prompt = f"{system_instruction}\n\n{contents}" if system_instruction else contents
        payload: dict[str, Any] = {
            "contents": [{"parts": [{"text": full_prompt}]}],
            "generationConfig": {
                "temperature": 0.1,
            },
        }

        with httpx.Client(timeout=6.0) as http_client:
            for model_name in models_to_try[:3]:
                # Key goes in a header, never the URL, so it cannot leak into request logs.
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
                try:
                    resp = http_client.post(url, json=payload, headers={"x-goog-api-key": api_key})
                    if resp.status_code == 200:
                        data = resp.json()
                        candidates = data.get("candidates", [])
                        if candidates:
                            parts = candidates[0].get("content", {}).get("parts", [])
                            if parts and "text" in parts[0]:
                                return parts[0]["text"]
                    else:
                        err_text = resp.text[:160]
                        logger.warning(
                            f"Model '{model_name}' returned HTTP {resp.status_code}: {err_text}. Trying next fallback..."
                        )
                        last_error = RuntimeError(f"HTTP {resp.status_code}: {err_text}")
                        if resp.status_code in (400, 403) and "API_KEY_INVALID" in resp.text:
                            raise ValueError("Invalid GEMINI_API_KEY in backend/.env")
                except ValueError:
                    raise
                except Exception as e:
                    logger.warning(f"Model '{model_name}' request failed ({e}). Trying next fallback...")
                    last_error = e
                    continue

        if last_error:
            raise last_error
        raise RuntimeError("All Gemini models are currently unavailable.")

    @staticmethod
    def _is_id_or_index_col(name: str) -> bool:
        low = name.lower().strip()
        return (
            low.endswith("id")
            or low.endswith("_id")
            or low.endswith("key")
            or low.endswith("code")
            or low.endswith("ref")
            or low in {"id", "uuid", "guid", "url", "number", "year", "round", "index", "seq"}
        )

    @staticmethod
    def _is_single_value_intent(user_message: str) -> bool:
        """Returns True when the user asks for a single scalar value or extreme rather than a chart/breakdown."""
        q = (user_message or "").lower().strip()
        if not q:
            return False

        # Explicit user preference for a single value / no visualization wins unconditionally
        if re.search(
            r"\b(single value|one value|exact value|just the value|no chart|no graph|without (?:a )?(?:chart|graph))\b",
            q,
        ):
            return True

        # Explicit visualization, time-series trend, top-N list, or multi-group comparison wants a chart
        if re.search(
            r"\b(chart|graph|plot|visual|visualize|trend|over time|time series|distribution|histogram|breakdown|compare|comparison|vs|versus|correlation|scatter|pie|bar|line|each|every|per|grouped)\b",
            q,
        ):
            return False
        if re.search(r"\b(top|bottom|first|last)\s+\d+\b", q):
            return False

        # "max/total X by <dimension>" implies a multi-group aggregation
        has_group_by = bool(re.search(r"\bby\s+[a-z0-9_]+", q))
        if has_group_by:
            return False

        # Singular extrema or overall scalar queries
        if re.search(
            r"\b(highest|maximum|max|peak|largest|biggest|greatest|lowest|minimum|min|smallest)\b",
            q,
        ):
            return True
        if re.search(r"\b(overall|grand total|total|average|avg|mean|median)\b", q) and not re.search(
            r"\b(across|among)\b", q
        ):
            return True

        return False

    def generate_starter_questions(self, summary: DatasetSummary) -> list[str]:
        """Generates 3 tailored starter questions instantaneously, excluding ID columns from summable metrics."""
        numeric_cols = [
            c.name
            for c in summary.columns
            if any(
                t in c.data_type.lower()
                for t in ["int", "double", "float", "decimal", "numeric", "real", "hugeint"]
            )
            and not self._is_id_or_index_col(c.name)
        ]
        cat_cols = [
            c.name
            for c in summary.columns
            if any(t in c.data_type.lower() for t in ["varchar", "text", "str", "char"])
            and not self._is_id_or_index_col(c.name)
        ]
        if not cat_cols:
            cat_cols = [
                c.name
                for c in summary.columns
                if any(t in c.data_type.lower() for t in ["varchar", "text", "str", "char"])
                and c.name.lower() != "url"
            ]
        date_cols = [
            c.name
            for c in summary.columns
            if any(t in c.data_type.lower() for t in ["date", "time"])
            or "date" in c.name.lower()
        ]

        questions: list[str] = []
        joins = dataset_manager.find_joinable_columns()
        if joins:
            # Prefer a confirmed join involving the active table; otherwise use top confirmed join
            active_tbl = summary.table_name
            preferred = next(
                (j for j in joins if j["left_table"] == active_tbl or j["right_table"] == active_tbl),
                joins[0],
            )
            questions.append(
                f"Join {preferred['left_table']} and {preferred['right_table']} on {preferred['left_col']} and show top 10 results"
            )
            if len(joins) > 1:
                second = next(
                    (
                        j
                        for j in joins
                        if (j["left_table"], j["right_table"]) != (preferred["left_table"], preferred["right_table"])
                    ),
                    None,
                )
                if second:
                    questions.append(
                        f"Compare {second['left_table']} and {second['right_table']} using {second['left_col']}"
                    )

        if numeric_cols and cat_cols:
            questions.append(f"What is the total {numeric_cols[0]} by {cat_cols[0]} in {summary.table_name}?")
            if len(cat_cols) > 1:
                questions.append(f"Show top 5 {cat_cols[1]} by {numeric_cols[0]} in {summary.table_name}")
            else:
                questions.append(f"Show top 5 {cat_cols[0]} by {numeric_cols[0]} in {summary.table_name}")
        elif numeric_cols:
            questions.append(f"Summarize min, average, and max {numeric_cols[0]} in {summary.table_name}")
        if len(numeric_cols) >= 2 and cat_cols:
            questions.append(
                f"Which {cat_cols[-1]} has the highest {numeric_cols[1]}?"
            )
        elif date_cols and numeric_cols:
            questions.append(f"How does {numeric_cols[0]} trend over {date_cols[0]}?")
        elif cat_cols:
            questions.append(f"How many unique {cat_cols[0]} are in {summary.table_name}?")

        if len(questions) < 3:
            questions.extend(
                [
                    f"Show row counts across all loaded tables" if len(summary.loaded_tables) > 1 else f"Show the first 10 rows of {summary.table_name}",
                    f"Summarize key statistics in {summary.table_name}",
                    f"Are there any missing values in {summary.table_name}?",
                ]
            )

        return questions[:3]

    def discover_ai_relationships(self) -> list[dict[str, Any]]:
        """Uses Gemini to spot semantic relationships across tables (especially columns with different names)."""
        if len(dataset_manager.tables) < 2:
            return []
        self._get_api_key()

        schema_context = dataset_manager.get_all_tables_schema_context()
        prompt = (
            "You are a database schema analyst. Inspect the following loaded tables and their sample values.\n"
            "Find pairs of columns across DIFFERENT tables that likely represent the same entity or joinable data, "
            "ESPECIALLY when column names are DIFFERENT (for example: customer_id vs buyer_code, driverRef vs code, team vs constructor).\n"
            "Ignore generic non-key columns like url, points, position, time, milliseconds, lap, sales, profit.\n"
            "Return ONLY valid JSON with this structure:\n"
            '{"relationships": [{"left_table": "...", "left_col": "...", "right_table": "...", "right_col": "...", "reason": "short explanation"}]}\n\n'
            f"<dataset_schema>\n{schema_context}\n</dataset_schema>"
        )
        raw_text = self._call_gemini_with_fallback(prompt)
        parsed = json.loads(self._clean_json_response(raw_text))
        rels = parsed.get("relationships", [])
        return rels if isinstance(rels, list) else []

    def _synthesize_grounded_answer(
        self,
        user_message: str,
        executed_steps: list[dict[str, Any]],
        fallback_suggestions: list[str],
    ) -> tuple[str, list[str]]:
        """Pass 2: feeds ACTUAL DuckDB query result rows back to Gemini to produce a data-grounded memo."""
        compact_results = [
            {
                "step": s["step_number"],
                "title": s["title"],
                "row_count": s["row_count"],
                "rows": s["records"][:15],
            }
            for s in executed_steps
        ]
        results_json = json.dumps(compact_results, default=str, indent=2)
        if len(results_json) > 9000:
            compact_results = [
                {
                    "step": s["step_number"],
                    "title": s["title"],
                    "row_count": s["row_count"],
                    "rows": s["records"][:6],
                }
                for s in executed_steps
            ]
            results_json = json.dumps(compact_results, default=str, indent=2)

        try:
            synth_prompt = SYNTHESIS_PROMPT.format(
                user_question=user_message,
                results_json=results_json,
            )
            raw_synth = self._call_gemini_with_fallback(synth_prompt)
            parsed_synth = json.loads(self._clean_json_response(raw_synth))
            answer = parsed_synth.get("answer")
            suggestions = parsed_synth.get("suggestions") or fallback_suggestions
            if answer and isinstance(answer, str) and answer.strip():
                return answer.strip(), suggestions[:3]
        except Exception as e:
            logger.warning(f"Pass-2 synthesis unavailable ({e}); building deterministic grounded summary.")

        # Deterministic grounded summary citing actual numbers from DuckDB rows
        lines: list[str] = []
        for s in executed_steps:
            recs = s["records"]
            if not recs:
                lines.append(f"**{s['title']}**: No matching rows returned.")
                continue
            cols = list(recs[0].keys())
            top = recs[0]
            if len(cols) >= 2:
                summary_parts = [f"`{k}` = **{top[k]}**" for k in cols[:3]]
                lines.append(
                    f"**{s['title']}** ({s['row_count']} rows) — Leading row: {', '.join(summary_parts)}."
                )
            else:
                lines.append(
                    f"**{s['title']}** ({s['row_count']} rows) — Top value: **{top[cols[0]]}**."
                )
        return "\n\n".join(lines) or "Query executed successfully.", fallback_suggestions[:3]

    def analyze_query(
        self, user_message: str, summary: DatasetSummary, history: list[dict] = None
    ) -> ChatResponse:
        """Multi-step grounded analyst: Plans 1-3 SQL queries, runs them in DuckDB, then synthesizes insights from real rows."""
        try:
            self._get_api_key()
        except ValueError as e:
            return ChatResponse(
                answer="Gemini API key is not configured. Set `GEMINI_API_KEY` in `backend/.env` to enable AI analysis.",
                error=str(e),
                suggestions=self.generate_starter_questions(summary),
            )

        schema_context = dataset_manager.get_all_tables_schema_context()
        safe_preview = [
            {
                str(k)[:80]: (v[:100] + "…" if isinstance(v, str) and len(v) > 100 else v)
                for k, v in row.items()
            }
            for row in summary.preview_rows[:3]
        ]
        sample_rows_json = json.dumps(safe_preview, default=str, indent=2)

        system_instruction = SYSTEM_ANALYST_PROMPT.format(
            schema_context=schema_context, sample_rows=sample_rows_json
        )

        prompt_content = f"User Question: {user_message}"
        if history and len(history) > 0:
            history_text = "\n".join(
                [f"{msg['role'].upper()}: {msg['content']}" for msg in history[-4:]]
            )
            prompt_content = f"Recent Conversation Context:\n{history_text}\n\nCurrent Question: {user_message}"

        try:
            raw_text = self._call_gemini_with_fallback(prompt_content, system_instruction)
            cleaned = self._clean_json_response(raw_text)
            parsed = json.loads(cleaned)
        except Exception as e:
            logger.warning(f"Cloud LLM unavailable ({e}); activating local DuckDB SQL analyzer fallback.")
            return self._local_nl_to_sql_fallback(user_message, summary)

        # Support both new multi-step `steps` array and legacy single `sql_query` key
        raw_steps = parsed.get("steps")
        if not isinstance(raw_steps, list):
            single_sql = parsed.get("sql_query")
            raw_steps = [{"title": "Analytical query", "sql_query": single_sql}] if single_sql else []

        direct_answer = parsed.get("direct_answer") or parsed.get("explanation")
        chart_dict = parsed.get("chart") or {}
        plan_suggestions = parsed.get("suggestions") or self.generate_starter_questions(summary)

        if not raw_steps:
            return ChatResponse(
                answer=direct_answer or "Ask a question about any of your loaded tables to run an analysis.",
                suggestions=plan_suggestions[:3],
            )

        # Execute up to 3 planned SQL queries via self-healing DuckDB runner
        executed_steps: list[dict[str, Any]] = []
        for idx, step_obj in enumerate(raw_steps[:3], start=1):
            sql_q = (step_obj or {}).get("sql_query")
            step_title = (step_obj or {}).get("title") or f"Step {idx}"
            if not sql_q or not isinstance(sql_q, str):
                continue
            records, col_names, executed_sql, err = self._execute_with_self_healing(
                sql_q, schema_context
            )
            if not err:
                executed_steps.append(
                    {
                        "step_number": len(executed_steps) + 1,
                        "title": step_title,
                        "sql_query": executed_sql,
                        "records": records,
                        "col_names": col_names,
                        "row_count": len(records),
                    }
                )

        if not executed_steps:
            logger.warning("All planned SQL queries failed; falling back to local DuckDB SQL analyzer.")
            return self._local_nl_to_sql_fallback(user_message, summary)

        # Pass 2: Grounded narrative synthesis using ACTUAL DuckDB results
        grounded_answer, final_suggestions = self._synthesize_grounded_answer(
            user_message=user_message,
            executed_steps=executed_steps,
            fallback_suggestions=plan_suggestions,
        )

        # Select primary step for chart + primary SQL/table preview
        chart_step_idx = chart_dict.get("step_index", 0)
        if not isinstance(chart_step_idx, int) or chart_step_idx < 0 or chart_step_idx >= len(executed_steps):
            chart_step_idx = 0
        primary = executed_steps[chart_step_idx]
        primary_records = primary["records"]
        primary_cols = primary["col_names"]

        single_value_intent = self._is_single_value_intent(user_message)
        chart_spec = None
        chart_type = chart_dict.get("chart_type", "none")
        if (
            chart_type
            and chart_type != "none"
            and len(primary_records) >= 2
            and not single_value_intent
        ):
            x_col = chart_dict.get("x_column")
            y_col = chart_dict.get("y_column")
            title = chart_dict.get("title") or primary["title"]

            if x_col not in primary_records[0] and len(primary_cols) >= 1:
                x_col = primary_cols[0]
            if y_col and y_col not in primary_records[0] and len(primary_cols) >= 2:
                y_col = primary_cols[1]

            if x_col in primary_records[0] and (y_col is None or y_col in primary_records[0]):
                chart_spec = ChartSpec(
                    chart_type=chart_type,
                    title=title,
                    x_column=x_col,
                    y_column=y_col,
                    data=primary_records[:50],
                )

        step_models = [
            InvestigationStep(
                step_number=s["step_number"],
                title=s["title"],
                sql_query=s["sql_query"],
                row_count=s["row_count"],
                preview_rows=s["records"][:10],
            )
            for s in executed_steps
        ]

        return ChatResponse(
            answer=grounded_answer,
            sql_query=primary["sql_query"],
            query_result=primary_records[:100],
            chart=chart_spec,
            steps=step_models,
            suggestions=final_suggestions,
        )

    def _execute_with_self_healing(
        self, sql_query: str, schema_context: str
    ) -> tuple[list[dict], list[str], str, str | None]:
        """Tries to execute SQL. If it fails, asks LLM to fix the query once."""
        try:
            records, cols = dataset_manager.execute_query(sql_query)
            return records, cols, sql_query, None
        except Exception as first_err:
            err_msg = str(first_err)
            logger.warning(
                f"SQL failed: {sql_query}. Error: {err_msg}. Attempting self-healing fix..."
            )
            try:
                fix_prompt = SQL_FIX_PROMPT.format(
                    original_query=sql_query,
                    error_message=err_msg,
                    schema_context=schema_context,
                )
                fixed_raw = self._call_gemini_with_fallback(fix_prompt)
                fixed_json = json.loads(self._clean_json_response(fixed_raw))
                corrected_sql = fixed_json.get("sql_query")

                if corrected_sql:
                    records, cols = dataset_manager.execute_query(corrected_sql)
                    return records, cols, corrected_sql, None
            except Exception as second_err:
                logger.error(f"Self-healing fix failed: {second_err}")

            return [], [], sql_query, err_msg

    def _local_nl_to_sql_fallback(
        self, user_message: str, summary: DatasetSummary
    ) -> ChatResponse:
        """Deterministic DuckDB SQL generator when Gemini API is experiencing 503 high demand."""
        q_lower = user_message.lower()

        # Check if user is asking for a multi-table JOIN and we have joinable columns
        joins = dataset_manager.find_joinable_columns()
        if ("join" in q_lower or "compare" in q_lower or "target" in q_lower) and joins:
            # Prefer a join whose table names are mentioned in the user's question
            j = next(
                (
                    cand
                    for cand in joins
                    if cand["left_table"].lower() in q_lower and cand["right_table"].lower() in q_lower
                ),
                next(
                    (
                        cand
                        for cand in joins
                        if cand["left_table"].lower() in q_lower or cand["right_table"].lower() in q_lower
                    ),
                    joins[0],
                ),
            )
            t1, t2 = j["left_table"], j["right_table"]
            c1, c2 = j["left_col"], j["right_col"]
            label_col = next(
                (
                    c.name
                    for c in dataset_manager.tables[t1]["columns"]
                    if any(t in c.data_type.lower() for t in ["varchar", "text", "str", "char"])
                    and not self._is_id_or_index_col(c.name)
                ),
                None,
            )
            t1_nums = [
                c.name
                for c in dataset_manager.tables[t1]["columns"]
                if any(t in c.data_type.lower() for t in ["int", "double", "float", "decimal", "numeric"])
                and c.name != c1
                and not self._is_id_or_index_col(c.name)
            ]
            t2_nums = [
                c.name
                for c in dataset_manager.tables[t2]["columns"]
                if any(t in c.data_type.lower() for t in ["int", "double", "float", "decimal", "numeric"])
                and c.name != c2
                and not self._is_id_or_index_col(c.name)
            ]
            group_col_sql = f'a."{label_col}"' if label_col else f'a."{c1}"'
            if t1_nums and t2_nums:
                n1, n2 = t1_nums[0], t2_nums[0]
                sql = (
                    f'SELECT {group_col_sql}, ROUND(SUM(a."{n1}"), 2) AS "Total_{n1}", '
                    f'ROUND(AVG(b."{n2}"), 2) AS "Avg_{n2}" '
                    f'FROM "{t1}" a JOIN "{t2}" b ON a."{c1}" = b."{c2}" '
                    f'GROUP BY {group_col_sql} ORDER BY "Total_{n1}" DESC LIMIT 20'
                )
            elif t2_nums:
                n2 = t2_nums[0]
                sql = (
                    f'SELECT {group_col_sql}, COUNT(*) AS "Matched_Rows", '
                    f'ROUND(SUM(b."{n2}"), 2) AS "Total_{n2}" '
                    f'FROM "{t1}" a JOIN "{t2}" b ON a."{c1}" = b."{c2}" '
                    f'GROUP BY {group_col_sql} ORDER BY "Total_{n2}" DESC LIMIT 20'
                )
            else:
                sql = (
                    f'SELECT {group_col_sql}, COUNT(*) AS "Matched_Rows" '
                    f'FROM "{t1}" a JOIN "{t2}" b ON a."{c1}" = b."{c2}" '
                    f'GROUP BY {group_col_sql} ORDER BY "Matched_Rows" DESC LIMIT 20'
                )
            try:
                records, cols = dataset_manager.execute_query(sql)
                chart_spec = None
                if records and len(cols) >= 2:
                    chart_spec = ChartSpec(
                        chart_type="bar",
                        title=f"Joined {t1} & {t2} by {c1}",
                        x_column=cols[0],
                        y_column=cols[1],
                        data=records[:50],
                    )
                return ChatResponse(
                    answer=f"Executed a relational **SQL JOIN** between **`{t1}`** and **`{t2}`** on key **`{c1}`** ({len(records)} rows returned).",
                    sql_query=sql,
                    query_result=records[:100],
                    chart=chart_spec,
                    suggestions=self.generate_starter_questions(summary),
                )
            except Exception:
                pass

        all_numeric_cols = [
            c.name
            for c in summary.columns
            if any(
                t in c.data_type.lower()
                for t in ["int", "double", "float", "decimal", "numeric", "real", "hugeint"]
            )
        ]
        numeric_cols = [c for c in all_numeric_cols if not self._is_id_or_index_col(c)] or all_numeric_cols
        cat_cols = [
            c.name
            for c in summary.columns
            if any(t in c.data_type.lower() for t in ["varchar", "text", "str", "char"])
        ]
        date_cols = [
            c.name
            for c in summary.columns
            if any(t in c.data_type.lower() for t in ["date", "time", "timestamp"])
            or any(k in c.name.lower() for k in ["date", "time", "timestamp", "datetime"])
        ]

        # Match columns mentioned in user prompt
        matched_cats = [
            c for c in cat_cols if c.lower().replace("_", " ") in q_lower or c.lower() in q_lower
        ]
        if not matched_cats:
            if "customer" in q_lower:
                matched_cats = [c for c in cat_cols if "customer" in c.lower() or "name" in c.lower()]
            elif "category" in q_lower or "categories" in q_lower:
                matched_cats = [c for c in cat_cols if "cat" in c.lower()]
            elif "region" in q_lower:
                matched_cats = [c for c in cat_cols if "region" in c.lower()]

        matched_dates = [
            c for c in date_cols if c.lower().replace("_", " ") in q_lower or c.lower() in q_lower
        ]

        matched_nums = [
            c for c in numeric_cols if c.lower().replace("_", " ") in q_lower or c.lower() in q_lower
        ]
        if not matched_nums:
            if "revenue" in q_lower or "sales" in q_lower:
                matched_nums = [c for c in numeric_cols if "sale" in c.lower() or "rev" in c.lower()]
            elif "profit" in q_lower or "margin" in q_lower:
                matched_nums = [c for c in numeric_cols if "profit" in c.lower()]

        target_cat = (
            matched_cats[0]
            if matched_cats
            else (
                next(
                    (c for c in cat_cols if not any(k in c.lower() for k in ["id", "code"])),
                    cat_cols[0] if cat_cols else summary.columns[0].name,
                )
            )
        )
        target_num = (
            matched_nums[0]
            if matched_nums
            else (numeric_cols[0] if numeric_cols else None)
        )

        # Extract top N if requested
        top_match = re.search(r"top\s+(\d+)", q_lower)
        limit_val = int(top_match.group(1)) if top_match else 15
        single_value_intent = self._is_single_value_intent(user_message)

        # Dedicated single-value / extrema (MAX / MIN) handler — returns 1 crisp row with no chart
        is_max = bool(re.search(r"\b(highest|maximum|max|peak|largest|biggest|greatest)\b", q_lower))
        is_min = bool(re.search(r"\b(lowest|minimum|min|smallest)\b", q_lower))
        if (is_max or is_min) and not top_match and single_value_intent and target_num:
            agg_fn = "MIN" if (is_min and not is_max) else "MAX"
            label_word = "lowest" if agg_fn == "MIN" else "highest"

            asks_date_time = bool(
                re.search(r"\b(date|time|when|timestamp|datetime|day|month|year)\b", q_lower)
            )
            context_col = None
            if asks_date_time and (matched_dates or date_cols):
                context_col = matched_dates[0] if matched_dates else date_cols[0]
            elif matched_cats:
                context_col = matched_cats[0]
            elif date_cols:
                context_col = date_cols[0]
            elif target_cat and target_cat != target_num:
                context_col = target_cat

            if context_col:
                sql = (
                    f'WITH extrema AS (SELECT {agg_fn}("{target_num}") AS extreme_val '
                    f'FROM data_table WHERE "{target_num}" IS NOT NULL) '
                    f'SELECT d."{context_col}", d."{target_num}", '
                    f'(SELECT COUNT(*) FROM data_table WHERE "{target_num}" = e.extreme_val) AS "Tied_Rows" '
                    f'FROM data_table d CROSS JOIN extrema e '
                    f'WHERE d."{target_num}" = e.extreme_val '
                    f'ORDER BY d."{context_col}" ASC LIMIT 1'
                )
            else:
                sql = (
                    f'WITH extrema AS (SELECT {agg_fn}("{target_num}") AS extreme_val '
                    f'FROM data_table WHERE "{target_num}" IS NOT NULL) '
                    f'SELECT e.extreme_val AS "{target_num}", '
                    f'(SELECT COUNT(*) FROM data_table WHERE "{target_num}" = e.extreme_val) AS "Tied_Rows" '
                    f'FROM extrema e'
                )

            try:
                records, _ = dataset_manager.execute_query(sql)
                if records:
                    row = records[0]
                    val = row.get(target_num)
                    val_str = f"{val:,}" if isinstance(val, (int, float)) else str(val)
                    tied = int(row.get("Tied_Rows") or 1)
                    ctx_val = row.get(context_col) if context_col else None
                    if context_col and ctx_val is not None:
                        if tied > 1:
                            explanation = (
                                f"The {label_word} **`{target_num}`** in **{summary.filename}** is **{val_str}**, "
                                f"first recorded at **`{context_col}` = {ctx_val}** "
                                f"(tied across **{tied:,}** rows with the exact same value)."
                            )
                        else:
                            explanation = (
                                f"The {label_word} **`{target_num}`** in **{summary.filename}** is **{val_str}**, "
                                f"recorded at **`{context_col}` = {ctx_val}**."
                            )
                    else:
                        explanation = (
                            f"The {label_word} **`{target_num}`** in **{summary.filename}** is **{val_str}**"
                            + (f" (shared across **{tied:,}** rows)." if tied > 1 else ".")
                        )

                    return ChatResponse(
                        answer=explanation,
                        sql_query=sql,
                        query_result=records[:1],
                        chart=None,
                        suggestions=self.generate_starter_questions(summary),
                    )
            except Exception as exc:
                logger.warning(f"Extrema fallback query failed ({exc}); falling back to standard aggregation.")

        if ("how many" in q_lower or "count" in q_lower or "unique" in q_lower) and target_cat:
            sql = (
                f'SELECT "{target_cat}", COUNT(*) AS "Record_Count"'
                + (f', ROUND(SUM("{target_num}"), 2) AS "Total_{target_num}"' if target_num else "")
                + f' FROM data_table GROUP BY "{target_cat}" ORDER BY "Record_Count" DESC LIMIT {limit_val}'
            )
            y_col = f"Total_{target_num}" if target_num else "Record_Count"
            chart_title = f"Breakdown by {target_cat}"
        elif target_num and target_cat:
            agg_fn = "AVG" if ("average" in q_lower or "avg" in q_lower) else "SUM"
            alias = f"{'Avg' if agg_fn == 'AVG' else 'Total'}_{target_num}"
            sql = (
                f'SELECT "{target_cat}", ROUND({agg_fn}("{target_num}"), 2) AS "{alias}", COUNT(*) AS "Count" '
                f'FROM data_table GROUP BY "{target_cat}" ORDER BY "{alias}" DESC LIMIT {limit_val}'
            )
            y_col = alias
            chart_title = f"{alias.replace('_', ' ')} by {target_cat}"
        else:
            sql = f"SELECT * FROM data_table LIMIT {limit_val}"
            y_col = None
            chart_title = f"Preview of {summary.filename}"

        try:
            records, cols = dataset_manager.execute_query(sql)
            if records and target_cat in records[0]:
                distinct_cnt = len(records)
                top_item = records[0].get(target_cat)
                top_val = records[0].get(y_col) if y_col else None
                if top_val is not None:
                    explanation = (
                        f"Found **{distinct_cnt} distinct `{target_cat}` groups** in **{summary.filename}**. "
                        f"The leading group is **{top_item}** with **{y_col.replace('_', ' ')}** of **{top_val:,}**."
                    )
                else:
                    explanation = f"Found **{distinct_cnt} distinct `{target_cat}` values** in **{summary.filename}**."
            else:
                explanation = f"Executed DuckDB query across **{summary.filename}** ({len(records)} rows returned)."

            chart_spec = None
            if (
                records
                and len(records) >= 2
                and not single_value_intent
                and y_col
                and target_cat in records[0]
                and y_col in records[0]
            ):
                chart_spec = ChartSpec(
                    chart_type="bar",
                    title=chart_title,
                    x_column=target_cat,
                    y_column=y_col,
                    data=records[:50],
                )

            return ChatResponse(
                answer=explanation,
                sql_query=sql,
                query_result=records[:100],
                chart=chart_spec,
                suggestions=self.generate_starter_questions(summary),
            )
        except Exception as e:
            return ChatResponse(
                answer=f"Could not process query: {e}",
                error=str(e),
                suggestions=self.generate_starter_questions(summary),
            )


analyst_engine = LLMAnalystEngine()
