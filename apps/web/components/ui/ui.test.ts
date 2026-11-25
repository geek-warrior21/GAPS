import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RichTextViewer } from "@/components/math/RichTextViewer";
import {
  Avatar,
  Button,
  Card,
  Frac,
  Mascot,
  Sheet,
  SparkIcon,
  SparksStar,
  Sprinkles,
  STATUS_LABELS,
  StatusChip,
  StatusIcon,
  type StatusType,
} from "./index";

describe("UI primitive library (components/ui)", () => {
  it("exports all required primitives from components/ui/index.ts", () => {
    expect(Button).toBeTypeOf("object"); // React.forwardRef
    expect(Card).toBeTypeOf("function");
    expect(StatusIcon).toBeTypeOf("function");
    expect(StatusChip).toBeTypeOf("function");
    expect(Frac).toBeTypeOf("function");
    expect(SparksStar).toBeTypeOf("function");
    expect(SparkIcon).toBeTypeOf("function");
    expect(Mascot).toBeTypeOf("function");
    expect(Sprinkles).toBeTypeOf("function");
    expect(Sheet).toBeTypeOf("function");
    expect(Avatar).toBeTypeOf("function");
  });

  it("Button renders Noto Sans 700 variants with --radius-md, leading icon, and zero trailing arrows", () => {
    const primaryLg = renderToStaticMarkup(
      React.createElement(
        Button,
        {
          variant: "primary",
          size: "lg",
          leadingIcon: React.createElement(SparkIcon),
        },
        "Start quest",
      ),
    );
    expect(primaryLg).toContain("bg-primary");
    expect(primaryLg).toContain("min-h-[56px]");
    expect(primaryLg).toContain("--radius-md");
    expect(primaryLg).toContain("font-body");
    expect(primaryLg).not.toContain("rounded-full");
    expect(primaryLg).not.toContain("→");

    const quietMd = renderToStaticMarkup(
      React.createElement(Button, { variant: "quiet", size: "md" }, "Hint"),
    );
    expect(quietMd).toContain("border-line");
    expect(quietMd).toContain("text-primary-deep");
    expect(quietMd).toContain("min-h-[48px]");

    const textBtn = renderToStaticMarkup(
      React.createElement(Button, { variant: "text" }, "Practice this"),
    );
    expect(textBtn).toContain("min-h-[44px]");
    expect(textBtn).toContain("text-primary");
  });

  it("Card supports surface, hero (.paper + sky), honey, feedback, and green (green-line) tones", () => {
    const heroHtml = renderToStaticMarkup(
      React.createElement(
        Card,
        { tone: "hero" },
        React.createElement("span", null, "Hero content"),
      ),
    );
    expect(heroHtml).toContain("hero-card");
    expect(heroHtml).toContain("paper");
    expect(heroHtml).toContain("overflow-hidden");

    const greenHtml = renderToStaticMarkup(
      React.createElement(Card, { tone: "green" }, React.createElement("span", null, "Success")),
    );
    expect(greenHtml).toContain("border-green-line");
    expect(greenHtml).toContain("--radius-lg");

    const feedbackHtml = renderToStaticMarkup(
      React.createElement(Card, { tone: "feedback" }, React.createElement("span", null, "Not yet")),
    );
    expect(feedbackHtml).toContain("bg-feedback-bg");
    expect(feedbackHtml).toContain("border-feedback-line");
  });

  it("StatusIcon uses viewBox 0 0 18 18 (r=7.5 outlined, r=8.2 solid) and hides icon inside StatusChip", () => {
    const statuses: StatusType[] = [
      "not_assessed",
      "needs_support",
      "developing",
      "demonstrated",
      "retained",
    ];

    for (const status of statuses) {
      const standalone = renderToStaticMarkup(React.createElement(StatusIcon, { status }));
      expect(standalone).toContain('viewBox="0 0 18 18"');
      expect(standalone).toContain('role="img"');
      const expectedEscaped = STATUS_LABELS[status].replaceAll("'", "&#x27;");
      expect(standalone).toContain(`aria-label="${expectedEscaped}"`);
      if (status === "demonstrated" || status === "retained") {
        expect(standalone).toContain('r="8.2"');
      } else {
        expect(standalone).toContain('r="7.5"');
      }

      const chip = renderToStaticMarkup(React.createElement(StatusChip, { status }));
      expect(chip).toContain('aria-hidden="true"');
      expect(chip).not.toContain('role="img"');
      expect(chip).toContain("--radius-xs");
      expect(chip).toContain(expectedEscaped);
    }
  });

  it("Frac and RichTextViewer render stacked Noto Sans fractions", () => {
    const fracHtml = renderToStaticMarkup(React.createElement(Frac, { n: 3, d: 4 }));
    expect(fracHtml).toContain('role="img"');
    expect(fracHtml).toContain('aria-label="3 over 4"');
    expect(fracHtml).toContain("font-body");

    const promptHtml = renderToStaticMarkup(
      React.createElement(RichTextViewer, {
        segments: [
          { t: "text", v: "Simplify" },
          { t: "frac", n: 3, d: 4 },
        ],
      }),
    );
    expect(promptHtml).toContain('aria-label="3 over 4"');
    expect(promptHtml).toContain('role="img"');
  });

  it("SparksStar handles digit sizing, 9999+ compact formatting, and SparkIcon uses viewBox 0 0 16 16", () => {
    const small = renderToStaticMarkup(React.createElement(SparksStar, { value: 45 }));
    expect(small).toContain('viewBox="0 0 100 96"');
    expect(small).toContain('aria-label="45 Sparks"');
    expect(small).toContain('font-size="26"');
    expect(small).not.toContain(">Sparks<");

    const fourDigits = renderToStaticMarkup(React.createElement(SparksStar, { value: 1250 }));
    expect(fourDigits).toContain('font-size="21"');
    expect(fourDigits).toContain(">1250<");

    const compact = renderToStaticMarkup(React.createElement(SparksStar, { value: 12400 }));
    expect(compact).toContain(">12.4k<");
    expect(compact).toContain('aria-label="12400 Sparks"');

    const spark = renderToStaticMarkup(React.createElement(SparkIcon));
    expect(spark).toContain('viewBox="0 0 16 16"');
    expect(spark).toContain("var(--honey)");
  });

  it("Mascot (all moods), Sprinkles, and Avatar follow DESIGN.md tangerine/blue tokens (no purple or pink)", () => {
    for (const mood of ["happy", "thinking", "cheer"] as const) {
      const mascotHtml = renderToStaticMarkup(React.createElement(Mascot, { mood }));
      expect(mascotHtml).toContain('viewBox="0 0 80 80"');
      expect(mascotHtml).toContain('aria-hidden="true"');
      expect(mascotHtml).toContain("var(--tangerine)");
      expect(mascotHtml).toContain("var(--honey)");
    }

    const sprinklesHtml = renderToStaticMarkup(React.createElement(Sprinkles));
    expect(sprinklesHtml).toContain('aria-hidden="true"');
    expect(sprinklesHtml).toContain("pointer-events-none");
    expect(sprinklesHtml).toContain("var(--primary-mid)");
    expect(sprinklesHtml).toContain("var(--sprinkle-blue)");
    expect(sprinklesHtml).toContain("var(--tangerine)");

    const avatarHtml = renderToStaticMarkup(React.createElement(Avatar, { initial: "m" }));
    expect(avatarHtml).toContain("bg-tangerine-soft");
    expect(avatarHtml).toContain("border-tangerine");
    expect(avatarHtml).toContain("rounded-full");
    expect(avatarHtml).toContain(">M<");
  });

  it("contains zero raw hex literals and zero legacy compatibility aliases", () => {
    const dirs = [import.meta.dirname, path.resolve(import.meta.dirname, "../../app/dev/ui")];
    const hexRe = /#[0-9a-fA-F]{3,8}\b/;
    for (const dir of dirs) {
      for (const file of fs.readdirSync(dir)) {
        if (file.endsWith(".test.ts")) continue;
        const content = fs.readFileSync(path.join(dir, file), "utf8");
        expect(hexRe.test(content), `${file} contains raw hex literal`).toBe(false);
      }
    }

    const globalsCss = fs.readFileSync(
      path.resolve(import.meta.dirname, "../../app/globals.css"),
      "utf8",
    );
    for (const alias of ["--primary-ink", "--teal", "--teal-ink", "--accent", "--accent-ink"]) {
      expect(globalsCss, `globals.css still defines removed alias ${alias}`).not.toContain(alias);
    }

    const layoutTsx = fs.readFileSync(
      path.resolve(import.meta.dirname, "../../app/layout.tsx"),
      "utf8",
    );
    expect(layoutTsx).toContain("preload: true");
    expect(layoutTsx).toContain("preload: false");
  });
});
