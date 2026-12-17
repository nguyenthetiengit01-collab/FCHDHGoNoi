/** Preserve the original response, including any session cookie mutations. */
export function privateResponse<T extends Response>(response: T): T {
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}
