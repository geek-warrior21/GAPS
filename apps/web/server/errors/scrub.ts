import { createHash } from "node:crypto";
import type { ErrorSource } from "@gaps/contracts";

export const ERROR_MESSAGE_MAX_BYTES = 500;
export const ERROR_STACK_MAX_BYTES = 8192;

const JWT_RE = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}\b/g;
const AUTH_SCHEME_RE = /\b(bearer|basic)\s+[A-Za-z0-9._~+/-]{6,}=*/gi;
const COOKIE_KV_RE = /\b(cookie|set-cookie|gaps_session)\s*[:=]\s*[^\s;,'"]+(?:\s*;\s*[^\n]+)?/gi;
const DB_URL_CRED_RE = /\bpostgres(?:ql)?:\/\/[^\s'")]+/gi;
const HTTP_URL_CRED_RE = /\bhttps?:\/\/[^/\s:@]+:[^/\s@]+@[^\s'")]+/gi;
const URL_QUERY_RE = /(\/[^\s?)'"\]]*)\?[^\s)'"\]]+/g;
const PRIVATE_KEY_RE =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;
const KEY_PREFIX_RE =
  /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{12,}|pk_(?:live|test)_[A-Za-z0-9_-]{12,}|gsk_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{16,}|GOCSPX-[A-Za-z0-9_-]{10,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|iso-[A-Za-z0-9_-]{12,})\b/g;
const SECRET_KV_RE =
  /\b(api[_-]?key|secret|token|password|passwd|totp|authorization)\s*[:=]\s*['"]?[^\s,'"&;]{4,}['"]?/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const INVITE_KV_RE = /\b(invite|join)[_-]?(?:code|token)?\s*[:=]\s*['"]?[A-Za-z0-9_-]{5,}['"]?/gi;
const HYPHEN_INVITE_RE = /\b(?=[A-Z0-9-]*\d)[A-Z0-9]{4,6}(?:-[A-Z0-9]{4,6}){1,6}\b/g;
const RAW_INVITE_RE = /\b[A-Z2-9]{20,32}\b/g;
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const PREFIXED_ID_RE =
  /\b(?:usr|stu|coh|ses|att|evt|dec|itm|qst|bos|slv|flg|wld|inv|erg|ere|org|fbk|job|llm)_[0-9A-Za-z]{12,32}\b/g;
const PHONE_CANDIDATE_RE = /(?:\+?\d[\d\s().-]{8,18}\d)/g;
const LONG_NUMBER_RE = /\b\d{6,}\b/g;

function truncateUtf8(text: string, maxBytes: number): string {
  const buf = Buffer.from(text, "utf8");
  if (buf.byteLength <= maxBytes) return text;
  let end = maxBytes;
  while (end > 0 && (buf[end]! & 0xc0) === 0x80) end -= 1;
  return buf.subarray(0, end).toString("utf8");
}

/**
 * Scrubs emails, phone numbers, JWTs, bearer/basic tokens, cookies, invite codes, API keys/secrets,
 * DB/URL credentials, query strings, UUIDs, prefixed IDs, and long numbers before storage.
 */
export function scrubErrorText(raw: string, maxBytes: number = ERROR_STACK_MAX_BYTES): string {
  if (!raw) return "";
  let out = raw;
  out = out.replace(PRIVATE_KEY_RE, "[redacted-key]");
  out = out.replace(DB_URL_CRED_RE, "postgres://[redacted]");
  out = out.replace(HTTP_URL_CRED_RE, "https://[redacted]");
  out = out.replace(URL_QUERY_RE, "$1");
  out = out.replace(JWT_RE, "[redacted-jwt]");
  out = out.replace(AUTH_SCHEME_RE, "$1 [redacted]");
  out = out.replace(COOKIE_KV_RE, "$1=[redacted]");
  out = out.replace(KEY_PREFIX_RE, "[redacted-key]");
  out = out.replace(SECRET_KV_RE, "$1=[redacted]");
  out = out.replace(EMAIL_RE, "[redacted-email]");
  out = out.replace(INVITE_KV_RE, "$1=[redacted-invite]");
  out = out.replace(HYPHEN_INVITE_RE, "[redacted-invite]");
  out = out.replace(RAW_INVITE_RE, "[redacted-invite]");
  out = out.replace(UUID_RE, "[redacted-id]");
  out = out.replace(PREFIXED_ID_RE, "[redacted-id]");
  out = out.replace(PHONE_CANDIDATE_RE, (match) => {
    const digits = match.replace(/\D/g, "");
    return digits.length >= 10 && digits.length <= 15 ? "[redacted-phone]" : match;
  });
  out = out.replace(LONG_NUMBER_RE, "[redacted-num]");
  return truncateUtf8(out.trim(), maxBytes);
}

/** Extracts a pathname without origin, query string, or entity IDs. */
export function scrubRoutePath(rawRoute: string | undefined): string {
  const input = (rawRoute ?? "").trim();
  if (!input) return "/";
  let pathname = input;
  if (/^https?:\/\//i.test(input)) {
    try {
      pathname = new URL(input).pathname;
    } catch {
      pathname = input;
    }
  } else {
    pathname = input.split(/[?#]/)[0] ?? "/";
  }
  const normalized = pathname
    .split("/")
    .map((seg) => {
      if (!seg) return seg;
      if (UUID_RE.test(seg) || PREFIXED_ID_RE.test(seg) || /^\d+$/.test(seg)) return ":id";
      UUID_RE.lastIndex = 0;
      PREFIXED_ID_RE.lastIndex = 0;
      return seg;
    })
    .join("/");
  const clean = scrubErrorText(normalized || "/", 200);
  return clean.startsWith("/") ? clean : `/${clean}`;
}

function normalizeFrame(line: string): string {
  return line
    .trim()
    .replace(/https?:\/\/[^/\s)]+/gi, "")
    .replace(/\?[^\s)]+/g, "")
    .replace(/:(\d+):(\d+)\b/g, "")
    .replace(/-[a-z0-9]{6,}\.(js|mjs|cjs|ts|tsx)\b/gi, ".$1")
    .replace(/\b[0-9a-f]{8,}\b/gi, "#")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ");
}

/**
 * Hashes source + error name + top 5 normalized stack frames (line/col, hashes, IDs stripped)
 * so the same bug groups together across builds.
 */
export function computeErrorFingerprint(source: ErrorSource, name: string, stack: string): string {
  const cleanName = scrubErrorText(name || "Error", 120)
    .replace(/\d+/g, "#")
    .trim();
  const lines = stack
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const frameLines = lines.filter((l) => l.startsWith("at ") || /@\S+/.test(l));
  const topFrames = (frameLines.length > 0 ? frameLines : lines.slice(1)).slice(0, 5);
  const normalizedFrames = topFrames.map(normalizeFrame).filter(Boolean);
  const basis = `${source}|${cleanName}|${normalizedFrames.join("|")}`;
  return createHash("sha256").update(basis).digest("hex");
}

/** Parses only coarse browser and OS families; raw user-agent strings are never stored. */
export function parseCoarseUserAgent(
  ua: string | null | undefined,
  source: ErrorSource,
): { readonly browserFamily: string; readonly osFamily: string } {
  if (!ua || !ua.trim()) {
    return source === "server"
      ? { browserFamily: "Server", osFamily: "Server" }
      : { browserFamily: "Other", osFamily: "Other" };
  }
  const s = ua;

  let browserFamily = "Other";
  if (/Edg\//i.test(s)) browserFamily = "Edge";
  else if (/OPR\/|Opera/i.test(s)) browserFamily = "Opera";
  else if (/SamsungBrowser/i.test(s)) browserFamily = "Samsung Internet";
  else if (/Firefox\/|FxiOS\//i.test(s)) browserFamily = "Firefox";
  else if (/Chrome\/|CriOS\//i.test(s)) browserFamily = "Chrome";
  else if (/Safari\//i.test(s)) browserFamily = "Safari";

  let osFamily = "Other";
  if (/Android/i.test(s)) osFamily = "Android";
  else if (/iPhone|iPad|iPod/i.test(s)) osFamily = "iOS";
  else if (/CrOS/i.test(s)) osFamily = "ChromeOS";
  else if (/Windows/i.test(s)) osFamily = "Windows";
  else if (/Macintosh|Mac OS X/i.test(s)) osFamily = "macOS";
  else if (/Linux/i.test(s)) osFamily = "Linux";

  return { browserFamily, osFamily };
}
