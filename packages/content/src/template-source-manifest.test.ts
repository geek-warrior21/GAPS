import { describe, expect, it } from "vitest";
import { TEMPLATES } from "./templates";
import {
  buildTemplateSourceManifest,
  templateSourceManifestProblems,
} from "./template-source-manifest";

describe("template source manifest (Session 13)", () => {
  it("is current and names the source file of every template", async () => {
    expect(await templateSourceManifestProblems(TEMPLATES.map((t) => t.id))).toEqual([]);
    const manifest = await buildTemplateSourceManifest();
    for (const t of TEMPLATES) {
      expect(manifest.files[manifest.templates[t.id]!], t.id).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
