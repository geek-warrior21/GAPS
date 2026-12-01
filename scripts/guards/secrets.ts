/**
 * Pure checker behind `pnpm check:secrets`: refuses committed credentials. Added after a Google
 * OAuth client secret reached `.env.example` in history (scrubbed 2026-12-01). gitleaks is not
 * a dependency, so this covers the providers Gaps uses plus common key shapes.
 */

export interface SecretFinding {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
}

export const SECRET_PATTERNS: ReadonlyArray<{ readonly rule: string; readonly pattern: RegExp }> = [
  { rule: "google-oauth-client-secret", pattern: /GOCSPX-[A-Za-z0-9_-]{10,}/ },
  {
    rule: "google-oauth-client-id",
    pattern: /\b\d{6,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com\b/,
  },
  { rule: "google-api-key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { rule: "openai-or-anthropic-key", pattern: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}/ },
  { rule: "groq-api-key", pattern: /\bgsk_[A-Za-z0-9]{40,}\b/ },
  { rule: "aws-access-key", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { rule: "github-token", pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { rule: "slack-token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
  { rule: "private-key", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

/** In env files, credential-named keys must be empty or an obvious placeholder. */
const ENV_CREDENTIAL_KEY =
  /^\s*(?:export\s+)?([A-Z0-9_]*(?:SECRET|API_KEY|TOKEN|PASSWORD|CLIENT_ID|SECRET_KEY))\s*=\s*(.*)$/;
const PLACEHOLDER = /^(?:["']?\s*["']?|replace-with[\w-]*.*|<[^>]*>|changeme|your-[\w-]+)$/i;

export function isEnvFile(file: string): boolean {
  const base = file.split("/").pop() ?? file;
  return base === ".env" || base.startsWith(".env.");
}

export function checkSourceForSecrets(file: string, source: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const env = isEnvFile(file);
  source.split("\n").forEach((text, index) => {
    for (const { rule, pattern } of SECRET_PATTERNS) {
      if (pattern.test(text)) findings.push({ file, line: index + 1, rule });
    }
    if (env) {
      const match = ENV_CREDENTIAL_KEY.exec(text);
      const value = match?.[2]?.replace(/(?:^|\s+)#.*$/, "").trim() ?? "";
      if (match && !PLACEHOLDER.test(value)) {
        findings.push({ file, line: index + 1, rule: `env-value:${match[1]}` });
      }
    }
  });
  return findings;
}
