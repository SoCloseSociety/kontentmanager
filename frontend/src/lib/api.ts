export type ApiResponse<T> = {
  data: T | null;
  error: { code: string; message: string; details?: unknown } | null;
};

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
  } catch {
    throw Object.assign(new Error("Le moteur local ne répond pas"), { code: "NETWORK_ERROR" });
  }
  let body: ApiResponse<T>;
  try {
    body = (await res.json()) as ApiResponse<T>;
  } catch {
    // The backend crashed before emitting the {data, error} envelope, or a proxy/gateway returned a
    // non-JSON page. Surface the HTTP status instead of an opaque "Unexpected token <" parse error.
    throw Object.assign(new Error(`Erreur réseau (${res.status} ${res.statusText || "sans réponse"})`), {
      code: "NETWORK_ERROR",
    });
  }
  if (body.error) {
    throw Object.assign(new Error(body.error.message), { code: body.error.code });
  }
  // null is a legitimate answer (e.g. "no backup drive set"), only `error` means failure.
  return body.data as T;
}
