/** Preserve the original response, including any session cookie mutations. */
export function privateResponse<T extends Response>(response: T): T {
  if (!response.headers.get("Cache-Control")?.split(",").some(
    (directive) => directive.trim().toLowerCase() === "no-store",
  )) {
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
  }
  return response;
}
