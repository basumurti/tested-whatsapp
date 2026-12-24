import type { SyncEventPayload } from '../types.ts';

// Session token held ONLY in JS memory (never written to localStorage/sessionStorage)
let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  };

  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  const res = await fetch(path, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string; ok?: boolean };

  if (res.status === 401 && !path.startsWith('/api/auth/login') && onUnauthorized) {
    onUnauthorized();
  }
  if (!res.ok) {
    throw new Error(data.error || `Request gagal (${res.status})`);
  }
  return data as T;
}

/**
 * Authenticated SSE stream reader using fetch + Authorization Bearer header
 * so tokens never appear in URL query strings.
 */
export function subscribeSyncStream(
  onEvent: (event: SyncEventPayload) => void
): () => void {
  const controller = new AbortController();
  let stopped = false;

  async function connect() {
    while (!stopped && authToken) {
      try {
        const res = await fetch('/api/sync/stream', {
          headers: { Authorization: `Bearer ${authToken}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          if (res.status === 401) return;
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!stopped) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';

          for (const chunk of parts) {
            const line = chunk.trim();
            if (!line.startsWith('data:')) continue;
            const raw = line.slice(5).trim();
            if (!raw) continue;
            try {
              const parsed = JSON.parse(raw) as SyncEventPayload;
              if (parsed.topic) onEvent(parsed);
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }
      } catch {
        if (stopped) break;
      }
      if (!stopped) {
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }

  connect();

  return () => {
    stopped = true;
    controller.abort();
  };
}
