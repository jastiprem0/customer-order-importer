export interface Preview {
  importId: string;
  filename: string;
  totalRows: number;
  readyRows: number;
  rowsNeedingCorrection: number;
  rowErrors: { row: number; field: string; reason: string }[];
}

export interface Receipt {
  importId: string;
  confirmedAt: string;
  ordersCreated: number;
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function post<T>(path: string, signal: AbortSignal, body?: FormData): Promise<T> {
  const response = await fetch(path, { method: 'POST', body, signal });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new ApiError(
      response.status,
      typeof error?.message === 'string' ? error.message : `Request failed (HTTP ${response.status}).`,
    );
  }
  return response.json();
}

export function previewOrders(file: File, signal: AbortSignal): Promise<Preview> {
  const form = new FormData();
  form.set('file', file);
  return post('/imports/preview', signal, form);
}

export function confirmImport(importId: string, signal: AbortSignal): Promise<Receipt> {
  return post(`/imports/${encodeURIComponent(importId)}/confirm`, signal);
}
