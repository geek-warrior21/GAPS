import { describe, expect, it } from "vitest";
import { assertSameOrigin } from "./origin";

const post = (origin?: string) =>
  new Request("http://localhost:3000/api/v1/auth/signup", {
    method: "POST",
    headers: origin ? { origin } : {},
  });

describe("same-origin check", () => {
  it("allows the app's own origin, the configured base URL and requests without Origin", () => {
    expect(() =>
      assertSameOrigin(post("http://localhost:3000"), "https://gaps.example"),
    ).not.toThrow();
    expect(() =>
      assertSameOrigin(post("https://gaps.example"), "https://gaps.example"),
    ).not.toThrow();
    expect(() => assertSameOrigin(post(), "https://gaps.example")).not.toThrow();
  });

  it("refuses other sites with 403 ORIGIN_NOT_ALLOWED", () => {
    try {
      assertSameOrigin(post("https://evil.example"), "https://gaps.example");
      expect.unreachable();
    } catch (err) {
      expect(err).toMatchObject({ statusCode: 403, code: "ORIGIN_NOT_ALLOWED" });
    }
  });
});
