from typing import Any, Optional
from pydantic import BaseModel, Field


class ColumnInfo(BaseModel):
    name: str
    data_type: str
    sample_values: list[Any] = []
    null_count: int = 0


class TableMetadata(BaseModel):
    table_name: str
    filename: str
    row_count: int
    column_count: int
    columns: list[str] = Field(default_factory=list)


class RelationshipItem(BaseModel):
    id: str
    left_table: str
    left_col: str
    right_table: str
    right_col: str
    join_type: str = "INNER"  # "INNER", "LEFT", "RIGHT", "FULL"
    status: str = "suggested"  # "confirmed", "suggested", "rejected"
    match_kind: str = "exact_key"  # "exact_key", "similar_data", "ai_suggested", "manual"
    overlap_ratio: float = 0.0
    reason: str = ""


class BriefHighlight(BaseModel):
    label: str
    value: str
    detail: str
    table_name: str = ""


class AnomalyAlert(BaseModel):
    severity: str = "info"  # "warning", "info"
    kind: str  # "negative_values", "outliers", "missing_data", "orphan_keys"
    title: str
    detail: str
    table_name: str
    investigate_prompt: str


class AutoBrief(BaseModel):
    headline: str
    highlights: list[BriefHighlight] = Field(default_factory=list)
    anomalies: list[AnomalyAlert] = Field(default_factory=list)


class RelationshipUpsertRequest(BaseModel):
    left_table: str = Field(min_length=1, max_length=120)
    left_col: str = Field(min_length=1, max_length=200)
    right_table: str = Field(min_length=1, max_length=120)
    right_col: str = Field(min_length=1, max_length=200)
    join_type: str = Field(default="INNER", pattern=r"^(INNER|LEFT|RIGHT|FULL)$")
    status: str = Field(default="confirmed", pattern=r"^(confirmed|suggested|rejected)$")


class RelationshipUpdateRequest(BaseModel):
    left_table: Optional[str] = Field(default=None, min_length=1, max_length=120)
    left_col: Optional[str] = Field(default=None, min_length=1, max_length=200)
    right_table: Optional[str] = Field(default=None, min_length=1, max_length=120)
    right_col: Optional[str] = Field(default=None, min_length=1, max_length=200)
    join_type: Optional[str] = Field(default=None, pattern=r"^(INNER|LEFT|RIGHT|FULL)$")
    status: Optional[str] = Field(default=None, pattern=r"^(confirmed|suggested|rejected)$")


class DatasetSummary(BaseModel):
    dataset_id: str
    table_name: str = "data_table"
    filename: str
    row_count: int
    column_count: int
    columns: list[ColumnInfo]
    preview_rows: list[dict[str, Any]]
    suggested_questions: list[str] = Field(default_factory=list)
    loaded_tables: list[TableMetadata] = Field(default_factory=list)
    relationships: list[RelationshipItem] = Field(default_factory=list)
    auto_brief: Optional[AutoBrief] = None


class ChatMessage(BaseModel):
    role: str = Field(pattern=r"^(user|assistant)$")
    content: str = Field(max_length=20_000)


class ChatRequest(BaseModel):
    dataset_id: str = Field(max_length=200)
    message: str = Field(min_length=1, max_length=2_000)
    history: list[ChatMessage] = Field(default_factory=list, max_length=20)


class SqlQueryRequest(BaseModel):
    sql: str = Field(min_length=1, max_length=10_000)


class ChartSpec(BaseModel):
    chart_type: str = "none"  # "bar", "line", "scatter", "pie", "histogram", "none"
    title: str = ""
    x_column: Optional[str] = None
    y_column: Optional[str] = None
    color_column: Optional[str] = None
    data: Optional[list[dict[str, Any]]] = None


class InvestigationStep(BaseModel):
    step_number: int
    title: str
    sql_query: str
    row_count: int = 0
    preview_rows: list[dict[str, Any]] = Field(default_factory=list)


class ChatResponse(BaseModel):
    answer: str
    sql_query: Optional[str] = None
    query_result: Optional[list[dict[str, Any]]] = None
    chart: Optional[ChartSpec] = None
    steps: list[InvestigationStep] = Field(default_factory=list)
    suggestions: list[str] = Field(default_factory=list)
    error: Optional[str] = None
