export interface ColumnInfo {
  name: string;
  data_type: string;
  sample_values: any[];
  null_count: number;
}

export interface TableMetadata {
  table_name: string;
  filename: string;
  row_count: number;
  column_count: number;
  columns: string[];
}

export interface RelationshipItem {
  id: string;
  left_table: string;
  left_col: string;
  right_table: string;
  right_col: string;
  join_type: 'INNER' | 'LEFT' | 'RIGHT' | 'FULL' | string;
  status: 'confirmed' | 'suggested' | 'rejected' | string;
  match_kind: 'exact_key' | 'similar_data' | 'ai_suggested' | 'manual' | string;
  overlap_ratio: number;
  reason: string;
}

export interface BriefHighlight {
  label: string;
  value: string;
  detail: string;
  table_name: string;
}

export interface AnomalyAlert {
  severity: 'warning' | 'info' | string;
  kind: 'negative_values' | 'outliers' | 'missing_data' | 'orphan_keys' | string;
  title: string;
  detail: string;
  table_name: string;
  investigate_prompt: string;
}

export interface AutoBrief {
  headline: string;
  highlights: BriefHighlight[];
  anomalies: AnomalyAlert[];
}

export interface DatasetSummary {
  dataset_id: string;
  table_name?: string;
  filename: string;
  row_count: number;
  column_count: number;
  columns: ColumnInfo[];
  preview_rows: Record<string, any>[];
  suggested_questions?: string[];
  loaded_tables?: TableMetadata[];
  relationships?: RelationshipItem[];
  auto_brief?: AutoBrief | null;
}

export interface ChartSpec {
  chart_type: 'bar' | 'line' | 'scatter' | 'pie' | 'histogram' | 'none';
  title: string;
  x_column?: string;
  y_column?: string;
  color_column?: string;
  data?: Record<string, any>[];
}

export interface InvestigationStep {
  step_number: number;
  title: string;
  sql_query: string;
  row_count: number;
  preview_rows: Record<string, any>[];
}

export interface ChatResponse {
  answer: string;
  sql_query?: string | null;
  query_result?: Record<string, any>[] | null;
  chart?: ChartSpec | null;
  steps?: InvestigationStep[];
  suggestions: string[];
  error?: string | null;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sql_query?: string | null;
  query_result?: Record<string, any>[] | null;
  chart?: ChartSpec | null;
  steps?: InvestigationStep[];
  suggestions?: string[];
  error?: string | null;
  timestamp: string;
}
