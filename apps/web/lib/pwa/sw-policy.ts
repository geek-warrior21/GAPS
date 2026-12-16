export const SW_NEVER_CACHE_PREFIXES = [
  "/api/",
  "/console",
  "/teacher",
  "/login",
  "/signup",
  "/welcome",
  "/profile",
  "/session",
  "/home",
  "/worlds",
  "/join",
  "/account",
] as const;

export const SW_SHELL_ONLY_PATHS = ["/offline", "/icons/"] as const;

export function isNeverCachePath(pathname: string): boolean {
  return SW_NEVER_CACHE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix),
  );
}

export function isStaticShellAsset(pathname: string): boolean {
  if (isNeverCachePath(pathname)) return false;
  if (pathname.startsWith("/_next/static/")) return true;
  if (pathname.startsWith("/icons/")) return true;
  if (pathname.endsWith(".woff2")) return true;
  if (pathname === "/offline") return true;
  return false;
}

export function shouldCacheResponse(
  pathname: string,
  cacheControlHeader: string | null | undefined,
  hasSetCookie: boolean,
): boolean {
  if (isNeverCachePath(pathname)) return false;
  if (hasSetCookie) return false;
  const cc = (cacheControlHeader ?? "").toLowerCase();
  if (cc.includes("no-store") || cc.includes("private")) return false;
  return isStaticShellAsset(pathname);
}

export function shouldRegisterServiceWorker(env: {
  readonly nodeEnv: string | undefined;
  readonly protocol: string;
  readonly hostname: string;
}): boolean {
  if (env.nodeEnv !== "production") return false;
  if (env.protocol === "https:") return true;
  return env.hostname === "localhost" || env.hostname === "127.0.0.1";
}
