import { DatasetSummary, ChatResponse } from '@/types';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
export const ACCESS_KEY_STORAGE_KEY = 'app-access-key';

export function getAuthHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const key = localStorage.getItem(ACCESS_KEY_STORAGE_KEY)?.trim();
  return key ? { 'X-API-Key': key } : {};
}

export async function uploadDataset(file: File): Promise<DatasetSummary> {
  const formData = new FormData();
  formData.append('file', file);

  const res = await fetch(`${API_BASE_URL}/api/upload`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: formData,
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `Upload failed with status ${res.status}`);
  }

  return res.json();
}

export async function getCurrentDataset(): Promise<DatasetSummary> {
  const res = await fetch(`${API_BASE_URL}/api/dataset/current`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    throw new Error('No dataset currently loaded');
  }
  return res.json();
}

export async function getTablePreview(tableName: string, limit = 100): Promise<DatasetSummary> {
  const res = await fetch(
    `${API_BASE_URL}/api/tables/${encodeURIComponent(tableName)}/preview?limit=${limit}`,
    { headers: getAuthHeaders() }
  );
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `Failed to preview table ${tableName}`);
  }
  return res.json();
}

export async function activateTable(tableName: string): Promise<DatasetSummary> {
  const res = await fetch(`${API_BASE_URL}/api/tables/${encodeURIComponent(tableName)}/activate`, {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `Failed to activate table ${tableName}`);
  }
  return res.json();
}

export async function deleteTable(tableName: string): Promise<DatasetSummary | null> {
  const res = await fetch(`${API_BASE_URL}/api/tables/${encodeURIComponent(tableName)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `Failed to delete table ${tableName}`);
  }
  const data = await res.json();
  return data.active_dataset || null;
}

export async function createRelationship(payload: {
  left_table: string;
  left_col: string;
  right_table: string;
  right_col: string;
  join_type?: string;
  status?: string;
}): Promise<DatasetSummary> {
  const res = await fetch(`${API_BASE_URL}/api/relationships`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || 'Failed to create relationship');
  }
  return res.json();
}

export async function updateRelationship(
  relId: string,
  payload: {
    left_table?: string;
    left_col?: string;
    right_table?: string;
    right_col?: string;
    join_type?: string;
    status?: string;
  }
): Promise<DatasetSummary> {
  const res = await fetch(`${API_BASE_URL}/api/relationships/${encodeURIComponent(relId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || 'Failed to update relationship');
  }
  return res.json();
}

export async function deleteRelationship(relId: string): Promise<DatasetSummary> {
  const res = await fetch(`${API_BASE_URL}/api/relationships/${encodeURIComponent(relId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || 'Failed to delete relationship');
  }
  return res.json();
}

export async function aiScanRelationships(): Promise<{ added_count: number; dataset: DatasetSummary }> {
  const res = await fetch(`${API_BASE_URL}/api/relationships/ai-scan`, {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || 'AI relationship scan failed');
  }
  return res.json();
}

export async function sendChatMessage(
  datasetId: string,
  message: string,
  history: { role: string; content: string }[] = []
): Promise<ChatResponse> {
  const res = await fetch(`${API_BASE_URL}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({
      dataset_id: datasetId,
      message,
      history,
    }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `Chat request failed: ${res.statusText}`);
  }

  return res.json();
}

export async function executeRawSql(
  sql: string
): Promise<{ columns: string[]; rows: Record<string, any>[]; count: number }> {
  const res = await fetch(`${API_BASE_URL}/api/query/sql`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ sql }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || 'SQL query execution failed');
  }
  return data;
}

export async function checkBackendHealth(): Promise<{ online: boolean; authRequired: boolean }> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/health`, { cache: 'no-store' });
    if (!res.ok) return { online: false, authRequired: false };
    const data = await res.json().catch(() => ({}));
    return { online: true, authRequired: Boolean(data.auth_required) };
  } catch {
    return { online: false, authRequired: false };
  }
}
