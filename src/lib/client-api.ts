import type { ApiErrorBody, ForecastResponse, Rating, ShowingView } from './types';

/** What the UI shows when a call fails: always a sentence a non-technical person can read. */
export class ClientError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 15000;

async function request<T>(url: string, init: RequestInit = {}, outer?: AbortSignal): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException('timeout', 'TimeoutError')), TIMEOUT_MS);
  outer?.addEventListener('abort', () => ctrl.abort(outer.reason));
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal, headers: { 'Content-Type': 'application/json', ...init.headers } });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* not JSON */
    }
    if (!res.ok) {
      const e = (body as ApiErrorBody | null)?.error;
      throw new ClientError(e?.message ?? 'Something went wrong. Please try again.', e?.code ?? `http_${res.status}`, e?.fields);
    }
    if (body === null) throw new ClientError('Something went wrong. Please try again.', 'bad_response');
    return body as T;
  } catch (err) {
    if (err instanceof ClientError) throw err;
    if (outer?.aborted) throw err; // the caller cancelled on purpose (e.g. switched city): not an error
    if (ctrl.signal.aborted) {
      throw new ClientError('This is taking longer than usual. Please try again in a moment.', 'timeout');
    }
    throw new ClientError("We can't reach the server. Check your internet connection and try again.", 'network');
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  forecast: (city: string, signal?: AbortSignal) =>
    request<ForecastResponse>(`/api/forecast?city=${encodeURIComponent(city)}`, {}, signal),
  showings: (signal?: AbortSignal) => request<{ data: ShowingView[] }>('/api/showings', {}, signal).then((r) => r.data),
  createShowing: (input: { city: string; address: string; agentName: string; date: string; slotStart: number }) =>
    request<{ data: ShowingView }>('/api/showings', { method: 'POST', body: JSON.stringify(input) }).then((r) => r.data),
  deleteShowing: (id: string) => request<{ ok: true }>(`/api/showings/${id}`, { method: 'DELETE' }),
};

export const RATING_LABEL: Record<Rating, string> = { great: 'Great', good: 'Good', fair: 'Fair', poor: 'Poor' };
