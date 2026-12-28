export async function safeJson<T = Record<string, unknown>>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text.trim()) {
    throw new Error(`Server returned HTTP ${res.status} (empty response)`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Server returned HTTP ${res.status}: ${text.slice(0, 140)}`);
  }
}
