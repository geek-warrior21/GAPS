import { afterEach, describe, expect, it } from "vitest";
import { GET as getTeacherCohorts } from "@/app/api/v1/teacher/cohorts/route";
import { GET as getTeacherFlags } from "@/app/api/v1/teacher/flags/route";
import { GET as getCohortRoster } from "@/app/api/v1/cohorts/[cohortId]/roster/route";
import { POST as postResetPin } from "@/app/api/v1/students/[studentId]/reset-pin/route";
import { POST as postClassLookup } from "@/app/api/v1/classes/lookup/route";
import { POST as postClassJoin } from "@/app/api/v1/classes/join/route";
import { POST as postClassLeave } from "@/app/api/v1/classes/leave/route";
import { loginStaff, STAFF_SIGN_IN_FAILED } from "./auth/service";
import { isSchoolFeaturesEnabled } from "./runtime-policy";

describe("SCHOOL_FEATURES_ENABLED flag (authorization & parking)", () => {
  const originalFlag = process.env.SCHOOL_FEATURES_ENABLED;

  afterEach(() => {
    if (originalFlag === undefined) {
      delete process.env.SCHOOL_FEATURES_ENABLED;
    } else {
      process.env.SCHOOL_FEATURES_ENABLED = originalFlag;
    }
  });

  it("defaults to false in production and respects explicit true/false", () => {
    expect(isSchoolFeaturesEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(
      isSchoolFeaturesEnabled({ NODE_ENV: "production", SCHOOL_FEATURES_ENABLED: "false" }),
    ).toBe(false);
    expect(
      isSchoolFeaturesEnabled({ NODE_ENV: "production", SCHOOL_FEATURES_ENABLED: "true" }),
    ).toBe(true);
    expect(isSchoolFeaturesEnabled({ NODE_ENV: "test", SCHOOL_FEATURES_ENABLED: "false" })).toBe(
      false,
    );
    expect(isSchoolFeaturesEnabled({ NODE_ENV: "test" })).toBe(true);
  });

  it("returns 404 for teacher APIs and class-join APIs when SCHOOL_FEATURES_ENABLED=false", async () => {
    process.env.SCHOOL_FEATURES_ENABLED = "false";

    const req = new Request("http://localhost:3000/api/v1/teacher/cohorts", {
      method: "GET",
    });
    expect((await getTeacherCohorts(req)).status).toBe(404);
    expect((await getTeacherFlags(req)).status).toBe(404);
    expect(
      (
        await getCohortRoster(req, {
          params: Promise.resolve({ cohortId: "coh_01J00000000000000000000001" }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await postResetPin(
          new Request("http://localhost:3000/api/v1/students/stu_1/reset-pin", {
            method: "POST",
          }),
          { params: Promise.resolve({ studentId: "stu_1" }) },
        )
      ).status,
    ).toBe(404);

    const postReq = new Request("http://localhost:3000/api/v1/classes/join", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
      body: JSON.stringify({ code: "DEMO7A" }),
    });
    expect((await postClassLookup(postReq)).status).toBe(404);
    expect((await postClassJoin(postReq)).status).toBe(404);
    expect((await postClassLeave(postReq)).status).toBe(404);
  });

  it("refuses teacher sign-in when SCHOOL_FEATURES_ENABLED=false (staff_admin stays allowed)", async () => {
    process.env.SCHOOL_FEATURES_ENABLED = "false";
    await expect(
      loginStaff({ email: "teacher@demo.gaps", password: "TeacherDemo2026!" }, undefined, {
        NODE_ENV: "test",
        SCHOOL_FEATURES_ENABLED: "false",
      }),
    ).rejects.toThrow(STAFF_SIGN_IN_FAILED);
  });
});
