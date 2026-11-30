import { describe, expect, it } from "vitest";
import {
  ALL_COMPONENT_IDS,
  PLANNABLE_COMPONENT_IDS,
  PlannerModeSchema,
} from "@gaps/contracts/intel";
import { toPlanRegistryEntries } from "@gaps/contracts";
import {
  ALL_COMPONENT_SPECS,
  COMPONENT_REGISTRY,
  PLANNABLE_COMPONENT_SPECS,
  REGISTRY_ENTRIES,
  estimateTokens,
  getComponentEntry,
  registryForPrompt,
} from "./index";

const FORBIDDEN_STYLE_PROP_RE = /^(color|colour|font|fontSize|size|class|className|style|css)$/i;
const FORBIDDEN_CONTENT_LITERAL_RE =
  /\b(fractions|numerator|denominator|photosynthesis|circuits|conductor|condenser|volcano|volcanoes|lcm|hcf)\b|MATH-|SCI-/i;

describe("@gaps/registry", () => {
  it("registers every ComponentId from @gaps/contracts/intel exactly once", () => {
    const registeredIds = REGISTRY_ENTRIES.map((e) => e.spec.id);
    expect(registeredIds.length).toBe(ALL_COMPONENT_IDS.length);
    expect(new Set(registeredIds)).toEqual(new Set(ALL_COMPONENT_IDS));

    for (const id of ALL_COMPONENT_IDS) {
      expect(getComponentEntry(id)?.spec.id).toBe(id);
    }

    const plannableIds = PLANNABLE_COMPONENT_SPECS.map((s) => s.id);
    expect(new Set(plannableIds)).toEqual(new Set(PLANNABLE_COMPONENT_IDS));
  });

  it("validates 2-4 domain-neutral fixtures against every component props schema", () => {
    for (const entry of REGISTRY_ENTRIES) {
      expect(
        entry.fixtures.length,
        `${entry.spec.id} must have 2-4 fixtures`,
      ).toBeGreaterThanOrEqual(2);
      expect(entry.fixtures.length, `${entry.spec.id} must have <= 4 fixtures`).toBeLessThanOrEqual(
        4,
      );

      for (const fixture of entry.fixtures) {
        const parsed = entry.spec.props.safeParse(fixture.props);
        expect(parsed.success, `${entry.spec.id}/${fixture.id} props invalid`).toBe(true);

        const serialized = JSON.stringify(fixture);
        expect(
          FORBIDDEN_CONTENT_LITERAL_RE.test(serialized),
          `${entry.spec.id}/${fixture.id} leaks domain content literal`,
        ).toBe(false);
      }
    }
  });

  it("never exposes styling props (color, font, size, class, style) in knobs or schemas", () => {
    for (const entry of REGISTRY_ENTRIES) {
      for (const knobKey of Object.keys(entry.spec.knobs)) {
        expect(
          FORBIDDEN_STYLE_PROP_RE.test(knobKey),
          `${entry.spec.id} exposes forbidden style knob '${knobKey}'`,
        ).toBe(false);
      }

      if (entry.spec.fallbackId) {
        expect(COMPONENT_REGISTRY[entry.spec.fallbackId]).toBeDefined();
      }
    }
  });

  it("keeps registryForPrompt(mode) compact and strictly under 2,500 tokens", () => {
    for (const mode of PlannerModeSchema.options) {
      const menu = registryForPrompt(mode);
      const tokens = estimateTokens(menu);
      expect(menu.length).toBeGreaterThan(200);
      expect(tokens, `Prompt menu for ${mode} exceeded 2,500 tokens (${tokens})`).toBeLessThan(
        2500,
      );
      expect(menu).toContain("text.frame");
      expect(menu).toContain("item.card");
      expect(menu).not.toContain("input.number");
      expect(menu).not.toContain("feedback.panel");
      expect(menu).not.toContain("game.boss");
    }
  });

  it("converts cleanly to plan schema exporter entries", () => {
    const entries = toPlanRegistryEntries(ALL_COMPONENT_SPECS);
    expect(entries.length).toBe(PLANNABLE_COMPONENT_IDS.length);
  });
});
