import { describe, expect, it } from "vitest";
import { SignupRequestSchema } from "@gaps/contracts";
import { serverErrorText } from "@/components/common/server-error-text";
import { errorResponse } from "./api";
import { SERVER_ERRORS } from "./server-errors";
import { EngineError } from "./session/engine";

/** Session 8: learner text from the server lives in en.json and travels as a message key. */
describe("server learner text", () => {
  it("sends the en.json key with the error, and the screen renders the text from it", async () => {
    const res = errorResponse(
      new EngineError(SERVER_ERRORS.worldGettingReady, 409, "COURSE_NOT_READY"),
    );
    const body = (await res.json()) as {
      error: { code: string; message: string; messageKey?: string };
    };
    expect(res.status).toBe(409);
    expect(body.error.messageKey).toBe("serverErrors.worldGettingReady");
    expect(serverErrorText({ messageKey: body.error.messageKey }, "fallback")).toBe(
      "This world is still getting ready. Check back in a moment.",
    );

    const parsed = SignupRequestSchema.safeParse({
      displayName: "",
      email: "a@example.com",
      password: "x",
      dateOfBirth: "2000-01-01",
      agreeToTerms: true,
    });
    expect(parsed.success).toBe(false);
    const zodBody = (await errorResponse(parsed.error).json()) as {
      error: { message: string; messageKey?: string };
    };
    expect(zodBody.error.messageKey).toMatch(/^serverErrors\./);
    expect(serverErrorText(zodBody.error, "fallback")).toBe(zodBody.error.message);
    expect(zodBody.error.message).not.toMatch(/^serverErrors\./);
  });
});
