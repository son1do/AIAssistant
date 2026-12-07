export const DEFAULT_FETCH_TIMEOUT_MS = 12_000;
export const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (compatible; DiscordGeminiBot/1.0)";

export interface FetchTimeoutOptions {
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export async function fetchResponseWithTimeout(
  url: string,
  options?: FetchTimeoutOptions,
): Promise<Response> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": DEFAULT_USER_AGENT,
        ...options?.headers,
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWithTimeout(
  url: string,
  options?: FetchTimeoutOptions,
): Promise<Response> {
  const res = await fetchResponseWithTimeout(url, options);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res;
}

export async function fetchTextWithTimeout(
  url: string,
  options?: FetchTimeoutOptions,
): Promise<string> {
  const res = await fetchWithTimeout(url, options);
  return await res.text();
}

export async function fetchJsonWithTimeout<T>(
  url: string,
  options?: FetchTimeoutOptions,
): Promise<T> {
  const res = await fetchWithTimeout(url, options);
  return (await res.json()) as T;
}
