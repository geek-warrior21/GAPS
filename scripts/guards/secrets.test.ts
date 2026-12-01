import { describe, expect, it } from "vitest";
import { checkSourceForSecrets } from "./secrets";

// Fake values are assembled at runtime so this file never contains a credential-shaped literal.
const fake = (...parts: string[]): string => parts.join("");
const rules = (file: string, source: string): string[] =>
  checkSourceForSecrets(file, source).map((f) => f.rule);

describe("check:secrets guard", () => {
  it("flags provider key shapes anywhere", () => {
    expect(rules("a.ts", `const s = "${fake("GOCSPX", "-", "a".repeat(28))}";`)).toEqual([
      "google-oauth-client-secret",
    ]);
    expect(
      rules("a.ts", fake("1234567890", "-", "b".repeat(32), ".apps.google", "usercontent.com")),
    ).toEqual(["google-oauth-client-id"]);
    expect(rules("a.md", fake("AI", "za", "C".repeat(35)))).toEqual(["google-api-key"]);
    expect(rules("a.ts", fake("sk", "-proj-", "d".repeat(40)))).toEqual([
      "openai-or-anthropic-key",
    ]);
    expect(rules("a.ts", fake("gs", "k_", "e".repeat(48)))).toEqual(["groq-api-key"]);
    expect(rules("a.ts", fake("AK", "IA", "ABCDEFGHIJKLMNOP"))).toEqual(["aws-access-key"]);
    expect(rules("a.ts", fake("gh", "p_", "f".repeat(36)))).toEqual(["github-token"]);
    expect(rules("a.pem", fake("-----BEGIN ", "PRIVATE KEY-----"))).toEqual(["private-key"]);
  });

  it("requires credential keys in env files to be empty or placeholders, and reports the line", () => {
    const env = [
      "GOOGLE_CLIENT_ID=",
      "SESSION_SECRET=replace-with-32-random-bytes",
      'OPENAI_API_KEY=""',
      "TOTP_SECRET_KEY=   # set in production",
      "TOTP_SECRET_KEY_VERSION=k1",
      "GROQ_API_KEY=real-looking-value-123",
    ].join("\n");
    expect(checkSourceForSecrets(".env.example", env)).toEqual([
      { file: ".env.example", line: 6, rule: "env-value:GROQ_API_KEY" },
    ]);
    expect(checkSourceForSecrets("notes.md", "GROQ_API_KEY=real-looking-value-123")).toEqual([]);
  });

  it("passes ordinary code", () => {
    expect(
      rules("a.ts", 'const key = process.env.TOTP_SECRET_KEY ?? "";\nconst task = "sk-ill";'),
    ).toEqual([]);
  });
});
