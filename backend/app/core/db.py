import re
import threading
import uuid
from pathlib import Path
from typing import Any, Tuple, Optional
import duckdb
import pandas as pd
from app.config import settings, UPLOAD_DIR
from app.core.security import validate_read_only_sql
from app.models.schemas import (
    AnomalyAlert,
    AutoBrief,
    BriefHighlight,
    ColumnInfo,
    DatasetSummary,
    RelationshipItem,
    TableMetadata,
)

_MAX_SAMPLE_CHARS = 80
_SKETCH_LIMIT = 400

# Columns that almost never act as relational foreign keys (prevents noisy joins like url/points/lap/position)
_NON_KEY_COLUMN_NAMES = {
    "url", "link", "href", "website", "image", "img", "avatar",
    "points", "position", "positiontext", "positionorder", "wins", "losses",
    "laps", "lap", "rank", "grid", "stop", "stops", "stint",
    "time", "milliseconds", "seconds", "duration", "fastestlap", "fastestlaptime", "fastestlapspeed",
    "q1", "q2", "q3", "fp1", "fp2", "fp3", "sprint",
    "sales", "profit", "revenue", "cost", "price", "amount", "total", "discount", "quantity", "qty", "tax",
    "count", "score", "rating", "age", "year", "month", "day", "round", "season",
    "lat", "lng", "lon", "latitude", "longitude", "alt", "altitude",
    "dob", "date", "created_at", "updated_at", "timestamp",
    "number", "status", "notes", "description", "comment", "comments", "text", "value", "flag",
}

_KEY_NAME_HINTS = (
    "id", "_id", "key", "code", "ref", "sku", "uuid", "guid",
    "region", "category", "country", "department", "dept", "store", "branch", "account", "email",
)


def _type_family(duckdb_type: str) -> str:
    t = duckdb_type.lower()
    if any(k in t for k in ("int", "hugeint", "uint", "bigint", "smallint", "tinyint")):
        return "integer"
    if any(k in t for k in ("varchar", "text", "char", "str", "uuid")):
        return "string"
    if any(k in t for k in ("double", "float", "decimal", "numeric", "real")):
        return "float"
    if any(k in t for k in ("date", "time")):
        return "temporal"
    return "other"


def _is_id_like_name(col_name: str) -> bool:
    low = col_name.lower().strip()
    if low in _NON_KEY_COLUMN_NAMES:
        return False
    return (
        low.endswith("id")
        or low.endswith("_id")
        or low.endswith("key")
        or low.endswith("_key")
        or low.endswith("code")
        or low.endswith("_code")
        or low.endswith("ref")
        or low.endswith("_ref")
        or low in _KEY_NAME_HINTS
    )


def _canonical_pair(t1: str, c1: str, t2: str, c2: str) -> tuple[str, str, str, str]:
    if (t1, c1.lower()) <= (t2, c2.lower()):
        return (t1, c1, t2, c2)
    return (t2, c2, t1, c1)


def _pair_key(t1: str, c1: str, t2: str, c2: str) -> tuple[str, str, str, str]:
    a, b, c, d = _canonical_pair(t1, c1, t2, c2)
    return (a, b.lower(), c, d.lower())


class DatasetManager:
    """Manages multiple DuckDB in-memory tables, file ingestion, relational schema profiling, and relationships."""

    def __init__(self):
        self.con = self._create_locked_connection()
        self._lock = threading.RLock()
        self.active_dataset_id: str | None = None
        self.active_table_name: str | None = None
        self.active_filename: str | None = None
        # table_name -> {"table_name", "filename", "columns", "row_count", "preview_rows", "col_sketches"}
        self.tables: dict[str, dict[str, Any]] = {}
        # rel_id -> RelationshipItem
        self.relationships: dict[str, RelationshipItem] = {}
        # Pairs explicitly deleted/dismissed by the user so auto-detection won't re-add them
        self.dismissed_pairs: set[tuple[str, str, str, str]] = set()

    @staticmethod
    def _create_locked_connection() -> duckdb.DuckDBPyConnection:
        """In-memory DuckDB with filesystem access restricted to UPLOAD_DIR and settings locked."""
        con = duckdb.connect(
            database=":memory:",
            config={
                "autoinstall_known_extensions": False,
                "autoload_known_extensions": False,
                "memory_limit": settings.DUCKDB_MEMORY_LIMIT,
                "threads": settings.DUCKDB_THREADS,
            },
        )
        upload_dir_sql = UPLOAD_DIR.as_posix().replace("'", "''")
        con.execute(f"SET allowed_directories = ['{upload_dir_sql}']")
        con.execute("SET enable_external_access = false")
        con.execute("SET lock_configuration = true")
        return con

    def _sanitize_table_name(self, filename: str) -> str:
        stem = Path(filename).stem.lower()
        clean = re.sub(r"[^a-z0-9_]", "_", stem)
        clean = re.sub(r"_+", "_", clean).strip("_")[:60]
        if not clean or clean[0].isdigit():
            clean = f"tbl_{clean}" if clean else "dataset_tbl"
        if clean == "data_table":
            clean = "uploaded_table"
        return clean

    def load_file(self, file_path: Path, filename: str) -> DatasetSummary:
        resolved_path = file_path.resolve()
        if UPLOAD_DIR not in resolved_path.parents:
            raise ValueError("File must be located inside the uploads directory.")

        ext = resolved_path.suffix.lower()
        table_name = self._sanitize_table_name(filename)
        if table_name not in self.tables and len(self.tables) >= settings.MAX_TABLES:
            raise ValueError(
                f"Table limit reached ({settings.MAX_TABLES}). Remove a table before uploading another."
            )

        path_sql = resolved_path.as_posix().replace("'", "''")
        with self._lock:
            if ext == ".csv":
                self.con.execute(
                    f"CREATE OR REPLACE TABLE \"{table_name}\" AS SELECT * FROM read_csv_auto('{path_sql}');"
                )
            elif ext in [".xlsx", ".xls"]:
                df = pd.read_excel(resolved_path)
                tmp_name = f"__tmp_{table_name}"
                self.con.register(tmp_name, df)
                try:
                    self.con.execute(f'CREATE OR REPLACE TABLE "{table_name}" AS SELECT * FROM "{tmp_name}";')
                finally:
                    self.con.unregister(tmp_name)
            elif ext == ".parquet":
                self.con.execute(
                    f"CREATE OR REPLACE TABLE \"{table_name}\" AS SELECT * FROM read_parquet('{path_sql}');"
                )
            else:
                raise ValueError(
                    f"Unsupported file format: {ext}. Please upload a CSV, Excel (.xlsx/.xls), or Parquet file."
                )

            self.tables[table_name] = self._profile_table(table_name, filename)
            self._recompute_relationships()
            return self.activate_table(table_name)

    @staticmethod
    def _truncate_sample(value: Any) -> Any:
        if isinstance(value, str) and len(value) > _MAX_SAMPLE_CHARS:
            return value[:_MAX_SAMPLE_CHARS] + "…"
        return value

    def _profile_table(self, table_name: str, filename: str) -> dict[str, Any]:
        count_res = self.con.execute(f'SELECT COUNT(*) FROM "{table_name}";').fetchone()
        row_count = count_res[0] if count_res else 0

        describe_res = self.con.execute(f'DESCRIBE "{table_name}";').fetchall()
        columns: list[ColumnInfo] = []
        col_sketches: dict[str, dict[str, Any]] = {}

        for row in describe_res:
            col_name = str(row[0])
            col_type = str(row[1])
            quoted = col_name.replace('"', '""')
            fam = _type_family(col_type)

            try:
                # Fetch up to _SKETCH_LIMIT distinct non-null values (fast even on large tables)
                sample_rows = self.con.execute(
                    f'SELECT DISTINCT "{quoted}" FROM "{table_name}" WHERE "{quoted}" IS NOT NULL LIMIT {_SKETCH_LIMIT};'
                ).fetchall()
                raw_vals = [s[0] for s in sample_rows]
                sample_vals = [self._truncate_sample(v) for v in raw_vals[:3]]
                sketch_set = {str(v).strip() for v in raw_vals if str(v).strip() != ""}
            except Exception:
                sample_vals = []
                sketch_set = set()

            try:
                if row_count <= 50_000:
                    stat_row = self.con.execute(
                        f'SELECT COUNT(*) - COUNT("{quoted}"), COUNT("{quoted}"), COUNT(DISTINCT "{quoted}") FROM "{table_name}";'
                    ).fetchone()
                else:
                    stat_row = self.con.execute(
                        f'SELECT COUNT(*) - COUNT("{quoted}"), COUNT("{quoted}"), APPROX_COUNT_DISTINCT("{quoted}") FROM "{table_name}";'
                    ).fetchone()
                null_count = int(stat_row[0]) if stat_row and stat_row[0] is not None else 0
                non_null_count = int(stat_row[1]) if stat_row and stat_row[1] is not None else 0
                distinct_count = int(stat_row[2]) if stat_row and stat_row[2] is not None else len(sketch_set)
            except Exception:
                null_count = 0
                non_null_count = row_count
                distinct_count = len(sketch_set)

            is_unique_key = non_null_count >= 2 and distinct_count >= int(non_null_count * 0.99)

            columns.append(
                ColumnInfo(
                    name=col_name,
                    data_type=col_type,
                    sample_values=sample_vals,
                    null_count=null_count,
                )
            )
            col_sketches[col_name] = {
                "family": fam,
                "distinct_count": distinct_count,
                "non_null_count": non_null_count,
                "is_unique_key": is_unique_key,
                "values": sketch_set,
            }

        preview_df = self.con.execute(f'SELECT * FROM "{table_name}" LIMIT 10;').df()
        preview_rows = self._clean_records(preview_df.to_dict(orient="records"))

        return {
            "table_name": table_name,
            "filename": filename,
            "row_count": row_count,
            "columns": columns,
            "preview_rows": preview_rows,
            "col_sketches": col_sketches,
        }

    def _compute_value_overlap(
        self, t1: str, c1: str, t2: str, c2: str
    ) -> tuple[float, float, int]:
        """Returns (overlap_ratio, jaccard, matched_count) from profiled column value sketches."""
        sk1 = self.tables.get(t1, {}).get("col_sketches", {}).get(c1)
        sk2 = self.tables.get(t2, {}).get("col_sketches", {}).get(c2)
        if not sk1 or not sk2:
            return 0.0, 0.0, 0
        s1: set[str] = sk1["values"]
        s2: set[str] = sk2["values"]
        if not s1 or not s2:
            return 0.0, 0.0, 0
        inter = len(s1 & s2)
        if inter == 0:
            return 0.0, 0.0, 0
        min_len = min(len(s1), len(s2))
        union_len = len(s1 | s2)
        return round(inter / min_len, 3), round(inter / union_len, 3), inter

    def _recompute_relationships(self) -> None:
        """Discovers star-schema key joins (auto-confirmed) and different-name similar-data suggestions (not auto-joined)."""
        valid_tables = set(self.tables.keys())
        # Keep manual / AI / user-modified relationships; rebuild auto-detected exact_key edges cleanly
        # so uploading a master PK table later (e.g. races.csv) collapses fact-to-fact hub edges into a clean star.
        self.relationships = {
            rid: rel
            for rid, rel in self.relationships.items()
            if rel.left_table in valid_tables
            and rel.right_table in valid_tables
            and rel.match_kind != "exact_key"
        }

        existing_pairs = {
            _pair_key(r.left_table, r.left_col, r.right_table, r.right_col)
            for r in self.relationships.values()
        }

        table_names = sorted(self.tables.keys())
        if len(table_names) < 2:
            return

        # Choose a single Primary Key hub table per key column name (star-schema anchoring).
        # Prefer a table whose name matches the key stem (e.g. 'drivers' for 'driverId', 'races' for 'raceId'),
        # then unique-key tables with fewest columns (lookup/dimension tables), then smallest row count.
        pk_anchor_by_col: dict[str, str] = {}
        pk_candidates: dict[str, list[str]] = {}
        tables_by_col: dict[str, list[str]] = {}
        for t in table_names:
            sk_map = self.tables[t].get("col_sketches", {})
            for col in self.tables[t]["columns"]:
                low = col.name.lower()
                tables_by_col.setdefault(low, []).append(t)
                if sk_map.get(col.name, {}).get("is_unique_key"):
                    pk_candidates.setdefault(low, []).append(t)

        for col_low, cands in pk_candidates.items():
            stem = re.sub(r"(_?id|_?key|_?code|_?ref)$", "", col_low)
            def _anchor_rank(tname: str) -> tuple[int, int, int, str]:
                tlow = tname.lower()
                name_match = 0 if (stem and (tlow == stem or tlow == f"{stem}s" or tlow.rstrip("s") == stem)) else 1
                col_cnt = len(self.tables[tname]["columns"])
                row_cnt = self.tables[tname]["row_count"]
                return (name_match, col_cnt, row_cnt, tname)
            pk_anchor_by_col[col_low] = min(cands, key=_anchor_rank)

        for i in range(len(table_names)):
            for j in range(i + 1, len(table_names)):
                t1 = table_names[i]
                t2 = table_names[j]
                info1 = self.tables[t1]
                info2 = self.tables[t2]
                sk1_map = info1.get("col_sketches", {})
                sk2_map = info2.get("col_sketches", {})

                for col1 in info1["columns"]:
                    c1 = col1.name
                    sk1 = sk1_map.get(c1)
                    if not sk1 or sk1["family"] not in ("integer", "string") or not sk1["values"]:
                        continue

                    for col2 in info2["columns"]:
                        c2 = col2.name
                        sk2 = sk2_map.get(c2)
                        if not sk2 or sk2["family"] != sk1["family"] or not sk2["values"]:
                            continue

                        pkey = _pair_key(t1, c1, t2, c2)
                        if pkey in existing_pairs or pkey in self.dismissed_pairs:
                            continue

                        same_name = c1.lower() == c2.lower()
                        overlap, jaccard, inter = self._compute_value_overlap(t1, c1, t2, c2)
                        if inter == 0:
                            continue

                        # Put the Primary Key anchor table on the left side when possible for clearer ER reading
                        anchor_tbl = pk_anchor_by_col.get(c1.lower()) if same_name else None
                        if anchor_tbl == t2 or (anchor_tbl is None and sk2["is_unique_key"] and not sk1["is_unique_key"]):
                            lt, lc, rt, rc = t2, c2, t1, c1
                        else:
                            lt, lc, rt, rc = _canonical_pair(t1, c1, t2, c2)
                        rel_id = f"{lt}.{lc}__{rt}.{rc}"
                        any_unique = sk1["is_unique_key"] or sk2["is_unique_key"]
                        both_unique = sk1["is_unique_key"] and sk2["is_unique_key"]
                        pct = int(round(overlap * 100))

                        if same_name:
                            low = c1.lower()
                            if low in _NON_KEY_COLUMN_NAMES:
                                continue

                            # Star-schema anchoring: if a PK anchor table exists for this column,
                            # connect only edges touching that single PK anchor (avoids N*(N-1)/2 spaghetti)
                            if anchor_tbl and t1 != anchor_tbl and t2 != anchor_tbl:
                                continue

                            # Avoid auto-confirming generic auto-increment `id` columns that are unique in both tables
                            if both_unique and low in {"id", "pk", "row_id", "index"}:
                                continue

                            # Exact key match anchored to a unique PK table -> Confirmed (1:N or 1:1)
                            if any_unique and (_is_id_like_name(c1) or overlap >= 0.50) and overlap >= 0.35:
                                pk_tbl = anchor_tbl or (t1 if sk1["is_unique_key"] else t2)
                                self.relationships[rel_id] = RelationshipItem(
                                    id=rel_id,
                                    left_table=lt,
                                    left_col=lc,
                                    right_table=rt,
                                    right_col=rc,
                                    join_type="INNER",
                                    status="confirmed",
                                    match_kind="exact_key",
                                    overlap_ratio=overlap,
                                    reason=f"Verified key '{lc}' with {pct}% data overlap (Primary Key in {pk_tbl}).",
                                )
                                existing_pairs.add(pkey)
                            elif not anchor_tbl and _is_id_like_name(c1) and overlap >= 0.45:
                                # No unique PK table loaded for this key yet (e.g. only fact tables share raceId):
                                # connect cleanly to the smallest hub table as a single star instead of N*(N-1)/2 pairs
                                hub_table = min(
                                    tables_by_col.get(low, [t1]),
                                    key=lambda tn: self.tables[tn]["row_count"],
                                )
                                if t1 != hub_table and t2 != hub_table:
                                    continue
                                self.relationships[rel_id] = RelationshipItem(
                                    id=rel_id,
                                    left_table=lt,
                                    left_col=lc,
                                    right_table=rt,
                                    right_col=rc,
                                    join_type="INNER",
                                    status="confirmed",
                                    match_kind="exact_key",
                                    overlap_ratio=overlap,
                                    reason=f"Shared key column '{lc}' with {pct}% overlap (hub table: {hub_table}; upload the master lookup table if available).",
                                )
                                existing_pairs.add(pkey)
                            elif overlap >= 0.55 and inter >= 3 and not both_unique:
                                # Same column name & similar data, non-key attribute -> suggest only!
                                self.relationships[rel_id] = RelationshipItem(
                                    id=rel_id,
                                    left_table=lt,
                                    left_col=lc,
                                    right_table=rt,
                                    right_col=rc,
                                    join_type="INNER",
                                    status="suggested",
                                    match_kind="similar_data",
                                    overlap_ratio=overlap,
                                    reason=f"Same column name '{lc}' with {pct}% shared values (non-unique attribute — review before joining).",
                                )
                                existing_pairs.add(pkey)
                        else:
                            # Different column names — judge similar data WITHOUT auto-joining!
                            if c1.lower() in _NON_KEY_COLUMN_NAMES or c2.lower() in _NON_KEY_COLUMN_NAMES:
                                continue

                            is_candidate = False
                            if sk1["family"] == "string":
                                avg_len1 = sum(len(v) for v in sk1["values"]) / max(len(sk1["values"]), 1)
                                avg_len2 = sum(len(v) for v in sk2["values"]) / max(len(sk2["values"]), 1)
                                if (
                                    inter >= 3
                                    and avg_len1 >= 2.0
                                    and avg_len2 >= 2.0
                                    and (
                                        (overlap >= 0.60 and jaccard >= 0.25)
                                        or (any_unique and overlap >= 0.70)
                                    )
                                ):
                                    is_candidate = True
                            elif sk1["family"] == "integer":
                                # Avoid linking two unrelated auto-increment PKs (e.g., driverId vs constructorId)
                                if (
                                    _is_id_like_name(c1)
                                    and _is_id_like_name(c2)
                                    and any_unique
                                    and not both_unique
                                    and inter >= 5
                                    and overlap >= 0.65
                                    and jaccard >= 0.25
                                ):
                                    is_candidate = True

                            if is_candidate:
                                self.relationships[rel_id] = RelationshipItem(
                                    id=rel_id,
                                    left_table=lt,
                                    left_col=lc,
                                    right_table=rt,
                                    right_col=rc,
                                    join_type="INNER",
                                    status="suggested",
                                    match_kind="similar_data",
                                    overlap_ratio=overlap,
                                    reason=(
                                        f"Different column names ('{lc}' vs '{rc}'), but {pct}% of sampled values match "
                                        f"({inter} shared values). Not joined yet — confirm if you want AI/SQL to join on this."
                                    ),
                                )
                                existing_pairs.add(pkey)

    def get_relationships(self) -> list[RelationshipItem]:
        order = {"confirmed": 0, "suggested": 1, "rejected": 2}
        return sorted(
            self.relationships.values(),
            key=lambda r: (order.get(r.status, 3), -r.overlap_ratio, r.left_table, r.right_table),
        )

    def upsert_relationship(
        self,
        left_table: str,
        left_col: str,
        right_table: str,
        right_col: str,
        join_type: str = "INNER",
        status: str = "confirmed",
        match_kind: str = "manual",
        reason: Optional[str] = None,
    ) -> RelationshipItem:
        with self._lock:
            if left_table not in self.tables:
                raise ValueError(f"Table '{left_table}' is not loaded.")
            if right_table not in self.tables:
                raise ValueError(f"Table '{right_table}' is not loaded.")
            if left_table == right_table and left_col.lower() == right_col.lower():
                raise ValueError("Cannot join a column to itself on the same table.")

            left_cols = {c.name for c in self.tables[left_table]["columns"]}
            right_cols = {c.name for c in self.tables[right_table]["columns"]}
            if left_col not in left_cols:
                raise ValueError(f"Column '{left_col}' not found in '{left_table}'.")
            if right_col not in right_cols:
                raise ValueError(f"Column '{right_col}' not found in '{right_table}'.")

            overlap, _, inter = self._compute_value_overlap(left_table, left_col, right_table, right_col)
            pkey = _pair_key(left_table, left_col, right_table, right_col)
            self.dismissed_pairs.discard(pkey)

            # Reuse existing id if pair already exists
            existing_id = next(
                (
                    rid
                    for rid, r in self.relationships.items()
                    if _pair_key(r.left_table, r.left_col, r.right_table, r.right_col) == pkey
                ),
                None,
            )
            rel_id = existing_id or f"rel_{uuid.uuid4().hex[:10]}"
            pct = int(round(overlap * 100))
            final_reason = reason or (
                f"User-defined relationship ({pct}% sampled value overlap, {inter} matched values)."
                if match_kind == "manual"
                else f"Detected relationship ({pct}% sampled value overlap)."
            )

            item = RelationshipItem(
                id=rel_id,
                left_table=left_table,
                left_col=left_col,
                right_table=right_table,
                right_col=right_col,
                join_type=join_type,
                status=status,
                match_kind=match_kind,
                overlap_ratio=overlap,
                reason=final_reason,
            )
            self.relationships[rel_id] = item
            return item

    def update_relationship(
        self,
        rel_id: str,
        left_table: Optional[str] = None,
        left_col: Optional[str] = None,
        right_table: Optional[str] = None,
        right_col: Optional[str] = None,
        join_type: Optional[str] = None,
        status: Optional[str] = None,
    ) -> RelationshipItem:
        with self._lock:
            if rel_id not in self.relationships:
                raise ValueError(f"Relationship '{rel_id}' not found.")

            curr = self.relationships[rel_id]
            new_lt = left_table or curr.left_table
            new_lc = left_col or curr.left_col
            new_rt = right_table or curr.right_table
            new_rc = right_col or curr.right_col
            new_jt = join_type or curr.join_type
            new_st = status or curr.status

            if new_lt not in self.tables:
                raise ValueError(f"Table '{new_lt}' is not loaded.")
            if new_rt not in self.tables:
                raise ValueError(f"Table '{new_rt}' is not loaded.")
            if new_lc not in {c.name for c in self.tables[new_lt]["columns"]}:
                raise ValueError(f"Column '{new_lc}' not found in '{new_lt}'.")
            if new_rc not in {c.name for c in self.tables[new_rt]["columns"]}:
                raise ValueError(f"Column '{new_rc}' not found in '{new_rt}'.")

            overlap, _, inter = self._compute_value_overlap(new_lt, new_lc, new_rt, new_rc)
            cols_changed = (new_lt, new_lc, new_rt, new_rc) != (
                curr.left_table,
                curr.left_col,
                curr.right_table,
                curr.right_col,
            )
            reason = (
                f"Edited by user ({int(round(overlap * 100))}% sampled value overlap, {inter} matched values)."
                if cols_changed
                else curr.reason
            )

            updated = RelationshipItem(
                id=rel_id,
                left_table=new_lt,
                left_col=new_lc,
                right_table=new_rt,
                right_col=new_rc,
                join_type=new_jt,
                status=new_st,
                match_kind="manual" if cols_changed else curr.match_kind,
                overlap_ratio=overlap,
                reason=reason,
            )
            self.relationships[rel_id] = updated
            return updated

    def delete_relationship(self, rel_id: str) -> None:
        with self._lock:
            if rel_id not in self.relationships:
                raise ValueError(f"Relationship '{rel_id}' not found.")
            rel = self.relationships.pop(rel_id)
            self.dismissed_pairs.add(
                _pair_key(rel.left_table, rel.left_col, rel.right_table, rel.right_col)
            )

    def merge_ai_suggested_relationships(self, candidates: list[dict[str, Any]]) -> int:
        """Merges AI-discovered candidate relationships strictly as 'suggested' (never auto-confirmed)."""
        added = 0
        with self._lock:
            existing_pairs = {
                _pair_key(r.left_table, r.left_col, r.right_table, r.right_col)
                for r in self.relationships.values()
            }
            for cand in candidates:
                lt = str(cand.get("left_table", "")).strip()
                lc = str(cand.get("left_col", "")).strip()
                rt = str(cand.get("right_table", "")).strip()
                rc = str(cand.get("right_col", "")).strip()
                reason = str(cand.get("reason", "AI semantic column similarity match.")).strip()
                if (
                    lt not in self.tables
                    or rt not in self.tables
                    or lt == rt
                    or lc not in {c.name for c in self.tables[lt]["columns"]}
                    or rc not in {c.name for c in self.tables[rt]["columns"]}
                ):
                    continue
                pkey = _pair_key(lt, lc, rt, rc)
                if pkey in existing_pairs or pkey in self.dismissed_pairs:
                    continue
                overlap, _, inter = self._compute_value_overlap(lt, lc, rt, rc)
                pct = int(round(overlap * 100))
                rel_id = f"ai_{uuid.uuid4().hex[:10]}"
                self.relationships[rel_id] = RelationshipItem(
                    id=rel_id,
                    left_table=lt,
                    left_col=lc,
                    right_table=rt,
                    right_col=rc,
                    join_type="INNER",
                    status="suggested",
                    match_kind="ai_suggested",
                    overlap_ratio=overlap,
                    reason=f"AI suggestion ({pct}% data overlap, {inter} shared values): {reason}",
                )
                existing_pairs.add(pkey)
                added += 1
        return added

    def activate_table(self, table_name: str) -> DatasetSummary:
        with self._lock:
            if table_name not in self.tables:
                raise ValueError(f"Table '{table_name}' is not loaded.")

            self.active_table_name = table_name
            self.active_dataset_id = table_name
            self.active_filename = self.tables[table_name]["filename"]

            self.con.execute("DROP VIEW IF EXISTS data_table;")
            self.con.execute(f'CREATE OR REPLACE VIEW data_table AS SELECT * FROM "{table_name}";')

            return self.get_summary()

    def remove_table(self, table_name: str) -> Optional[DatasetSummary]:
        with self._lock:
            if table_name not in self.tables:
                raise ValueError(f"Table '{table_name}' does not exist.")

            del self.tables[table_name]
            try:
                self.con.execute("DROP VIEW IF EXISTS data_table;")
                self.con.execute(f'DROP TABLE IF EXISTS "{table_name}";')
            except Exception:
                pass

            self._recompute_relationships()

            if len(self.tables) == 0:
                self.active_table_name = None
                self.active_dataset_id = None
                self.active_filename = None
                return None

            next_table = list(self.tables.keys())[-1]
            return self.activate_table(next_table)

    def get_loaded_tables_metadata(self) -> list[TableMetadata]:
        return [
            TableMetadata(
                table_name=t_name,
                filename=info["filename"],
                row_count=info["row_count"],
                column_count=len(info["columns"]),
                columns=[c.name for c in info["columns"]],
            )
            for t_name, info in self.tables.items()
        ]

    def find_joinable_columns(self) -> list[dict[str, str]]:
        """Returns ONLY confirmed table relationships for automatic SQL JOIN generation."""
        return [
            {
                "left_table": r.left_table,
                "right_table": r.right_table,
                "left_col": r.left_col,
                "right_col": r.right_col,
                "join_type": r.join_type,
            }
            for r in self.get_relationships()
            if r.status == "confirmed"
        ]

    def get_all_tables_schema_context(self) -> str:
        """Builds a schema description of all loaded tables and user-confirmed join keys for the LLM."""
        if not self.tables:
            return "No tables loaded."

        sections: list[str] = []
        for t_name, info in self.tables.items():
            is_active = " (ACTIVE DEFAULT TABLE / also aliased as `data_table`)" if t_name == self.active_table_name else ""
            col_lines = [
                f'  - "{col.name}" ({col.data_type}, Nulls: {col.null_count}, Samples: {col.sample_values})'
                for col in info["columns"]
            ]
            sections.append(
                f'Table: "{t_name}"{is_active} — File: {info["filename"]} ({info["row_count"]} rows)\n'
                + "\n".join(col_lines)
            )

        confirmed = [r for r in self.get_relationships() if r.status == "confirmed"]
        if confirmed:
            join_lines = [
                f'  - "{r.left_table}"."{r.left_col}" {r.join_type} JOIN "{r.right_table}"."{r.right_col}"'
                for r in confirmed
            ]
            sections.append(
                "Confirmed Relational Join Keys (use these verified paths when joining tables):\n"
                + "\n".join(join_lines)
            )

        suggested = [r for r in self.get_relationships() if r.status == "suggested"]
        if suggested:
            sug_lines = [
                f'  - "{r.left_table}"."{r.left_col}" ~ "{r.right_table}"."{r.right_col}" ({r.reason})'
                for r in suggested[:15]
            ]
            sections.append(
                "Unconfirmed Similar-Data Suggestions (informational only — do NOT join on these unless the user explicitly asks):\n"
                + "\n".join(sug_lines)
            )

        return "\n\n".join(sections)

    def _fmt_num(self, val: float) -> str:
        if abs(val) >= 1_000_000:
            return f"{val / 1_000_000:,.2f}M"
        if abs(val) >= 10_000:
            return f"{val:,.0f}"
        if float(val).is_integer():
            return f"{int(val):,}"
        return f"{val:,.2f}"

    def generate_auto_brief(self) -> AutoBrief:
        """Runs a fast deterministic DuckDB statistical & anomaly scan across loaded tables."""
        if not self.active_table_name or self.active_table_name not in self.tables:
            return AutoBrief(headline="No dataset loaded.")

        table_count = len(self.tables)
        total_rows_all = sum(info["row_count"] for info in self.tables.values())
        rels = self.get_relationships()
        confirmed_rels = [r for r in rels if r.status == "confirmed"]
        suggested_rels = [r for r in rels if r.status == "suggested"]

        active_name = self.active_table_name
        active_info = self.tables[active_name]

        if table_count > 1:
            headline = (
                f"{table_count} tables loaded ({total_rows_all:,} total rows) · "
                f"{len(confirmed_rels)} verified join{'s' if len(confirmed_rels) != 1 else ''}"
                + (f" · {len(suggested_rels)} pending suggestion{'s' if len(suggested_rels) != 1 else ''}" if suggested_rels else "")
            )
        else:
            headline = (
                f"{active_info['filename']} · {active_info['row_count']:,} rows across "
                f"{len(active_info['columns'])} columns"
            )

        highlights: list[BriefHighlight] = []
        anomalies: list[AnomalyAlert] = []

        # Pick best table to analyze primary metric (active table first, otherwise largest table with real metrics)
        def _metric_cols(tname: str) -> list[str]:
            cols = []
            for c in self.tables[tname]["columns"]:
                fam = _type_family(c.data_type)
                low = c.name.lower()
                if fam in ("integer", "float") and not _is_id_like_name(c.name) and low not in {"year", "round", "number", "position", "positionorder", "grid", "lap", "stop", "lat", "lng", "alt"}:
                    cols.append(c.name)
            return cols

        def _dim_cols(tname: str) -> list[str]:
            cols = []
            rc = self.tables[tname]["row_count"]
            max_groups = min(40, max(2, rc // 2))
            for c in self.tables[tname]["columns"]:
                fam = _type_family(c.data_type)
                low = c.name.lower()
                sk = self.tables[tname].get("col_sketches", {}).get(c.name, {})
                dcount = sk.get("distinct_count", 0)
                is_opaque_id = low.endswith("id") or low.endswith("_id") or low in {"id", "uuid", "guid", "url", "link", "notes", "description"}
                if (
                    fam == "string"
                    and not is_opaque_id
                    and 2 <= dcount <= max_groups
                ):
                    cols.append((dcount, c.name))
            # Prefer compact grouping dimensions (e.g., Region, Category) over near-unique names
            cols.sort(key=lambda x: x[0])
            return [name for _, name in cols]

        # 1. Workspace footprint highlight when multi-table
        if table_count > 1:
            largest_t = max(self.tables.values(), key=lambda x: x["row_count"])
            highlights.append(
                BriefHighlight(
                    label="Workspace Footprint",
                    value=f"{total_rows_all:,} rows",
                    detail=f"{table_count} tables · Largest: {largest_t['table_name']} ({largest_t['row_count']:,} rows)",
                    table_name=largest_t["table_name"],
                )
            )

        # 2. Primary metric & Pareto concentration scan on active table (or fallback table with metrics)
        target_tbl = active_name if _metric_cols(active_name) else next((t for t in self.tables if _metric_cols(t)), None)
        if target_tbl:
            m_cols = _metric_cols(target_tbl)
            d_cols = _dim_cols(target_tbl)
            primary_m = m_cols[0]
            q_m = primary_m.replace('"', '""')
            try:
                stats = self.con.execute(
                    f'SELECT SUM("{q_m}"), AVG("{q_m}"), MEDIAN("{q_m}"), MIN("{q_m}"), MAX("{q_m}"), STDDEV_SAMP("{q_m}") '
                    f'FROM "{target_tbl}" WHERE "{q_m}" IS NOT NULL;'
                ).fetchone()
                if stats and stats[0] is not None:
                    s_sum, s_avg, s_med, s_min, s_max, s_std = stats
                    highlights.append(
                        BriefHighlight(
                            label=f"Total {primary_m}",
                            value=self._fmt_num(float(s_sum)),
                            detail=f"Avg {self._fmt_num(float(s_avg))} · Median {self._fmt_num(float(s_med))} · Range {self._fmt_num(float(s_min))} to {self._fmt_num(float(s_max))}",
                            table_name=target_tbl,
                        )
                    )
                    # Check statistical outliers (>2.5 stddev above mean)
                    if s_std and float(s_std) > 0 and self.tables[target_tbl]["row_count"] >= 8:
                        threshold = float(s_avg) + 2.5 * float(s_std)
                        out_cnt = self.con.execute(
                            f'SELECT COUNT(*) FROM "{target_tbl}" WHERE "{q_m}" > {threshold};'
                        ).fetchone()
                        if out_cnt and out_cnt[0] > 0:
                            anomalies.append(
                                AnomalyAlert(
                                    severity="info",
                                    kind="outliers",
                                    title=f"{out_cnt[0]:,} high outlier{'s' if out_cnt[0] != 1 else ''} in {target_tbl}.{primary_m}",
                                    detail=f"Values exceed {self._fmt_num(threshold)} (>2.5 standard deviations above the mean of {self._fmt_num(float(s_avg))}).",
                                    table_name=target_tbl,
                                    investigate_prompt=f"Investigate the high outlier rows in {target_tbl} where {primary_m} is above {round(threshold, 2)} and explain what drives them.",
                                )
                            )
            except Exception:
                pass

            # Pareto concentration on top dimension
            if d_cols:
                dim = d_cols[0]
                q_d = dim.replace('"', '""')
                try:
                    top_row = self.con.execute(
                        f'SELECT "{q_d}", SUM("{q_m}") AS metric_sum, COUNT(*) AS cnt '
                        f'FROM "{target_tbl}" WHERE "{q_d}" IS NOT NULL AND "{q_m}" IS NOT NULL '
                        f'GROUP BY "{q_d}" ORDER BY metric_sum DESC LIMIT 1;'
                    ).fetchone()
                    total_pos = self.con.execute(
                        f'SELECT SUM("{q_m}") FROM "{target_tbl}" WHERE "{q_m}" > 0;'
                    ).fetchone()
                    if top_row and total_pos and total_pos[0] and float(total_pos[0]) > 0:
                        share = (float(top_row[1]) / float(total_pos[0])) * 100.0
                        highlights.append(
                            BriefHighlight(
                                label=f"Leading {dim}",
                                value=f"{top_row[0]} ({share:.1f}%)",
                                detail=f"{self._fmt_num(float(top_row[1]))} {primary_m} across {top_row[2]:,} rows in {target_tbl}",
                                table_name=target_tbl,
                            )
                        )
                except Exception:
                    pass

            # Check negative values across numeric metrics in target_tbl
            for mc in m_cols[:8]:
                q_mc = mc.replace('"', '""')
                try:
                    neg = self.con.execute(
                        f'SELECT COUNT(*), MIN("{q_mc}") FROM "{target_tbl}" WHERE "{q_mc}" < 0;'
                    ).fetchone()
                    if neg and neg[0] and neg[0] > 0:
                        pct_neg = (neg[0] / max(self.tables[target_tbl]["row_count"], 1)) * 100.0
                        anomalies.append(
                            AnomalyAlert(
                                severity="warning",
                                kind="negative_values",
                                title=f"{neg[0]:,} row{'s' if neg[0] != 1 else ''} with negative {mc} in {target_tbl}",
                                detail=f"Lowest value is {self._fmt_num(float(neg[1]))} ({pct_neg:.1f}% of rows).",
                                table_name=target_tbl,
                                investigate_prompt=f"Why are there negative {mc} rows in {target_tbl}? Break down the root cause by category, segment, or related attributes.",
                            )
                        )
                except Exception:
                    pass

        # 3. Missing data quality warnings (>15% nulls across loaded tables, prioritize active table)
        scan_order = [active_name] + [t for t in self.tables if t != active_name]
        for tname in scan_order[:5]:
            tinfo = self.tables[tname]
            rc = tinfo["row_count"]
            if rc == 0:
                continue
            worst_col = max(tinfo["columns"], key=lambda c: c.null_count, default=None)
            if worst_col and worst_col.null_count > 0:
                null_pct = (worst_col.null_count / rc) * 100.0
                if null_pct >= 15.0:
                    anomalies.append(
                        AnomalyAlert(
                            severity="warning" if null_pct >= 40.0 else "info",
                            kind="missing_data",
                            title=f"{tname}.{worst_col.name} is {null_pct:.1f}% empty",
                            detail=f"{worst_col.null_count:,} of {rc:,} rows have null values in this column.",
                            table_name=tname,
                            investigate_prompt=f"Analyze why {worst_col.name} has {null_pct:.1f}% missing values in {tname} and which groups are most affected.",
                        )
                    )
                    if len(anomalies) >= 4:
                        break

        # 4. Orphan foreign-key check on up to 2 confirmed joins (fast anti-join check)
        for rel in confirmed_rels[:2]:
            if len(anomalies) >= 4:
                break
            try:
                qlc = rel.left_col.replace('"', '""')
                qrc = rel.right_col.replace('"', '""')
                orphan = self.con.execute(
                    f'SELECT COUNT(DISTINCT r."{qrc}") FROM "{rel.right_table}" r '
                    f'LEFT JOIN "{rel.left_table}" l ON r."{qrc}" = l."{qlc}" '
                    f'WHERE r."{qrc}" IS NOT NULL AND l."{qlc}" IS NULL;'
                ).fetchone()
                if orphan and orphan[0] and orphan[0] > 0:
                    anomalies.append(
                        AnomalyAlert(
                            severity="warning",
                            kind="orphan_keys",
                            title=f"{orphan[0]:,} unmatched {rel.right_col} key{'s' if orphan[0] != 1 else ''} in {rel.right_table}",
                            detail=f"Values in {rel.right_table}.{rel.right_col} do not appear in {rel.left_table}.{rel.left_col}.",
                            table_name=rel.right_table,
                            investigate_prompt=f"Show which {rel.right_col} values in {rel.right_table} are missing from {rel.left_table} and how many rows are affected.",
                        )
                    )
            except Exception:
                pass

        return AutoBrief(
            headline=headline,
            highlights=highlights[:4],
            anomalies=anomalies[:4],
        )

    def get_summary(self) -> DatasetSummary:
        if not self.active_table_name or self.active_table_name not in self.tables:
            raise ValueError("No active dataset loaded.")

        info = self.tables[self.active_table_name]
        return DatasetSummary(
            dataset_id=self.active_table_name,
            table_name=self.active_table_name,
            filename=info["filename"],
            row_count=info["row_count"],
            column_count=len(info["columns"]),
            columns=info["columns"],
            preview_rows=info["preview_rows"],
            loaded_tables=self.get_loaded_tables_metadata(),
            relationships=self.get_relationships(),
            auto_brief=self.generate_auto_brief(),
        )

    def get_table_preview(self, table_name: str, limit: int = 100) -> DatasetSummary:
        """Returns schema + up to `limit` (1..200) preview rows for ANY loaded table without changing active state."""
        with self._lock:
            if table_name not in self.tables:
                raise ValueError(f"Table '{table_name}' is not loaded.")

            safe_limit = max(1, min(int(limit), 200))
            info = self.tables[table_name]
            preview_df = self.con.execute(f'SELECT * FROM "{table_name}" LIMIT {safe_limit};').df()
            preview_rows = self._clean_records(preview_df.to_dict(orient="records"))

            return DatasetSummary(
                dataset_id=table_name,
                table_name=table_name,
                filename=info["filename"],
                row_count=info["row_count"],
                column_count=len(info["columns"]),
                columns=info["columns"],
                preview_rows=preview_rows,
                loaded_tables=self.get_loaded_tables_metadata(),
                relationships=self.get_relationships(),
            )

    def execute_query(self, query: str, limit: int = 500) -> Tuple[list[dict[str, Any]], list[str]]:
        """Validates and executes a read-only SQL query with a row cap and timeout."""
        clean_query = validate_read_only_sql(query)
        wrapped_query = f"SELECT * FROM (\n{clean_query}\n) AS q LIMIT {int(limit)};"

        with self._lock:
            timer = threading.Timer(settings.QUERY_TIMEOUT_SECONDS, self.con.interrupt)
            timer.start()
            try:
                rel = self.con.execute(wrapped_query)
                col_names = [desc[0] for desc in rel.description]
                df = rel.df()
            except duckdb.InterruptException as exc:
                raise TimeoutError(
                    f"Query exceeded the {settings.QUERY_TIMEOUT_SECONDS:g}s time limit and was cancelled."
                ) from exc
            finally:
                timer.cancel()

        records = df.to_dict(orient="records")
        return self._clean_records(records), col_names

    def _clean_records(self, records: list[dict[str, Any]]) -> list[dict[str, Any]]:
        cleaned = []
        for row in records:
            cleaned_row = {}
            for k, v in row.items():
                if pd.api.types.is_scalar(v) and pd.isna(v):
                    cleaned_row[k] = None
                elif hasattr(v, "isoformat"):
                    cleaned_row[k] = v.isoformat()
                else:
                    cleaned_row[k] = v
            cleaned.append(cleaned_row)
        return cleaned


dataset_manager = DatasetManager()
