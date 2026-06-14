export type ApiResponse<T> = {
  data: T | null;
  error: { code: string; message: string; details?: unknown } | null;
};

const BASE_URL = ""; // same origin in release, Vite proxy would be configured in dev if needed

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  let body: ApiResponse<T>;
  try {
    body = (await res.json()) as ApiResponse<T>;
  } catch {
    // The backend crashed before emitting the {data, error} envelope, or a proxy/gateway returned a
    // non-JSON page. Surface the HTTP status instead of an opaque "Unexpected token <" parse error.
    throw Object.assign(new Error(`Erreur reseau (${res.status} ${res.statusText || "sans reponse"})`), {
      code: "NETWORK_ERROR",
    });
  }
  if (body.error) {
    throw Object.assign(new Error(body.error.message), { code: body.error.code });
  }
  if (body.data === null) {
    throw new Error("Empty response body");
  }
  return body.data;
}
