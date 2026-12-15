const localOrigin = "https://fulfillment.invalid";

function safeInternalReturn(value: unknown, roots: readonly string[], fallback: string) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  const rawPath = value.split(/[?#]/, 1)[0];
  if (rawPath.includes("%") || rawPath.split("/").some(segment => segment === "." || segment === "..")) return fallback;
  try {
    const url = new URL(value, localOrigin);
    const allowed = roots.some(root => url.pathname === root || url.pathname.startsWith(`${root}/`));
    if (url.origin !== localOrigin || !allowed || url.pathname.startsWith("//")) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch { return fallback; }
}

/** Canonicalize untrusted return paths before redirecting; never accept network paths or traversal. */
export function safeFulfillmentReturn(value: unknown, allowedPaths?: readonly string[], fallback = "/fulfillment") {
  if (allowedPaths) {
    if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
    const rawPath = value.split(/[?#]/, 1)[0];
    if (rawPath.includes("%") || rawPath.split("/").some(segment => segment === "." || segment === "..")) return fallback;
    try {
      const url = new URL(value, localOrigin);
      if (url.origin !== localOrigin || !allowedPaths.includes(url.pathname)) return fallback;
      return `${url.pathname}${url.search}${url.hash}`;
    } catch { return fallback; }
  }
  return safeInternalReturn(value, ["/fulfillment"], fallback);
}

export function safeNext(value: unknown) {
  return safeInternalReturn(value, ["/fulfillment", "/order"], "/fulfillment");
}

/** Error navigation never carries credentials, provider diagnostics or codes. */
export function loginErrorPath(error:"invalid"|"unavailable"|"confirmation-required",next:unknown){
  return `/login?${new URLSearchParams({error,next:safeNext(next)}).toString()}`;
}
