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
  const body = (await res.json()) as ApiResponse<T>;
  if (body.error) {
    throw Object.assign(new Error(body.error.message), { code: body.error.code });
  }
  if (body.data === null) {
    throw new Error("Empty response body");
  }
  return body.data;
}
