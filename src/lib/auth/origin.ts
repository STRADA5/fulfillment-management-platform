/** Use the owner's configured origin, never a caller-supplied Host header. */
export function applicationOrigin(value = process.env.APP_ORIGIN): string {
  if (!value) throw new Error("Application origin is not configured.");
  const url = new URL(value);
  const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((!localHttp && url.protocol !== "https:") || url.username || url.password
    || url.pathname !== "/" || url.search || url.hash) throw new Error("Application origin must be an approved HTTPS origin.");
  return url.origin;
}
