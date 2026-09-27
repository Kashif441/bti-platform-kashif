// Fetch wrapper for the BTI FastAPI backend. Attaches the JWT when one is stored.
export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Params = Record<string, string | number | boolean | null | undefined>;

export function buildQuery(params?: Params): string {
  if (!params) return "";
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  });
  const s = qs.toString();
  return s ? `?${s}` : "";
}

function authHeaders(): Record<string, string> {
  try {
    const token = typeof window !== "undefined" ? window.localStorage.getItem("access_token") : null;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

async function errorFrom(res: Response): Promise<ApiError> {
  let message = `${res.status} ${res.statusText}`;
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") message = body.detail;
    else if (Array.isArray(body?.detail)) message = body.detail.map((d: { msg: string }) => d.msg).join("; ");
  } catch {
    /* non-JSON error body */
  }
  return new ApiError(res.status, message);
}

export async function apiFetch<T>(path: string, init: RequestInit & { params?: Params } = {}): Promise<T> {
  const { params, headers, ...rest } = init;
  const res = await fetch(`${API_BASE}${path}${buildQuery(params)}`, {
    ...rest,
    cache: "no-store",
    headers: {
      ...(rest.body ? { "Content-Type": "application/json" } : {}),
      ...authHeaders(),
      ...(headers as Record<string, string> | undefined),
    },
  });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()) as T;
}

/** Download a binary/text response (CSV / PDF export) and hand it to the browser as a file. */
export async function apiDownload(path: string, params: Params, fallbackName: string): Promise<void> {
  const res = await fetch(`${API_BASE}${path}${buildQuery(params)}`, { headers: authHeaders(), cache: "no-store" });
  if (!res.ok) throw await errorFrom(res);
  const disposition = res.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/.exec(disposition);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = match?.[1] ?? fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
