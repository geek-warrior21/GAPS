import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ResolvedScreenDto } from "@gaps/contracts";
import { ALL_COMPONENT_IDS, type ComponentId } from "@gaps/contracts/intel";
import { REGISTRY_ENTRIES } from "@gaps/registry";
import { Screen } from "./Screen";
import { SCREEN_REGISTRY_MAP } from "./registry-map";
import {
  MediaImageInner,
  VisualBarChartInner,
  VisualFlowInner,
  VisualTableInner,
  VisualTimelineInner,
} from "./components/VisualExtras";

describe("<Screen /> unified component renderer", () => {
  it("maps every ComponentId in @gaps/contracts/intel and renders every fixture cleanly", () => {
    expect(Object.keys(SCREEN_REGISTRY_MAP).length).toBe(ALL_COMPONENT_IDS.length);

    for (const id of ALL_COMPONENT_IDS) {
      expect(SCREEN_REGISTRY_MAP[id]).toBeTypeOf("function");
    }

    for (const entry of REGISTRY_ENTRIES) {
      for (const fixture of entry.fixtures) {
        const html = renderToStaticMarkup(
          React.createElement(Screen, {
            screen: {
              mood: "calm",
              components: [
                {
                  c: entry.spec.id,
                  v: entry.spec.version,
                  props: fixture.props,
                  content: fixture.content,
                },
              ],
            },
          }),
        );
        expect(html, `${entry.spec.id}/${fixture.id} rendered empty`).toContain("data-testid");
        expect(html, `${entry.spec.id}/${fixture.id} triggered unexpected fallback`).not.toContain(
          "screen-fallback",
        );
      }
    }
  });

  it("renders spec fallbackId and emits structured error log for unknown components and bad props", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const unknownHtml = renderToStaticMarkup(
        React.createElement(Screen, {
          screen: {
            mood: "calm",
            components: [
              {
                c: "unknown.widget" as unknown as ComponentId,
                v: 1,
                props: {},
              },
            ],
          },
        }),
      );
      expect(unknownHtml).toContain('data-testid="screen-fallback"');
      expect(unknownHtml).toContain('data-fallback-from="unknown.widget"');
      expect(errSpy).toHaveBeenCalled();

      errSpy.mockClear();

      const badPropsHtml = renderToStaticMarkup(
        React.createElement(Screen, {
          screen: {
            mood: "focused",
            components: [
              {
                c: "explain.rephrase",
                v: 1,
                props: { forbiddenCssProp: "#ff0000" },
              },
            ],
          },
        }),
      );
      expect(badPropsHtml).toContain('data-testid="screen-fallback"');
      expect(badPropsHtml).toContain('data-fallback-from="explain.rephrase"');
      // explain.rephrase falls back to explain.card
      expect(badPropsHtml).toContain("help-explanation-card");
      expect(errSpy).toHaveBeenCalled();
    } finally {
      errSpy.mockRestore();
    }
  });

  it("enforces reduced-motion and screen-reader accessibility overrides on visuals and celebrate", () => {
    const screen: ResolvedScreenDto = {
      mood: "playful",
      components: [
        {
          c: "celebrate.moment",
          v: 1,
          props: { intensity: "big", line: "Well done." },
        },
        {
          c: "visual.fraction_bar",
          v: 1,
          props: {
            interactive: true,
            highlight: "whole",
            animate: true,
            textAlternative: "One out of four sections shaded.",
          },
          content: {
            type: "fraction_bar",
            bars: [{ parts: 4, shaded: 1 }],
          },
        },
      ],
    };

    const html = renderToStaticMarkup(
      React.createElement(Screen, {
        screen,
        accessibility: { reducedMotion: true, screenReader: true },
      }),
    );

    expect(html).toContain('data-testid="screen-celebrate-small"');
    expect(html).toContain('data-interactive="false"');
    expect(html).toContain('data-animate="false"');
    expect(html).toContain("One out of four sections shaded.");
    expect(html).not.toContain("More shaded");
  });

  it("renders lazy-split table, bar_chart, timeline, flow, and media_image primitives with explicit alt text", () => {
    const a11y = { reducedMotion: false, screenReader: true };
    expect(
      renderToStaticMarkup(
        React.createElement(VisualTableInner, {
          props: { highlight: 0, textAlternative: "Sample table summary." },
          content: { caption: "Demo", columns: ["A", "B"], rows: [["1", "2"]] },
          a11y,
        }),
      ),
    ).toContain("Sample table summary.");
    expect(
      renderToStaticMarkup(
        React.createElement(VisualBarChartInner, {
          props: { textAlternative: "Chart alt." },
          content: { title: "Bars", bars: [{ label: "X", value: 5 }] },
          a11y,
        }),
      ),
    ).toContain("Chart alt.");
    expect(
      renderToStaticMarkup(
        React.createElement(VisualTimelineInner, {
          props: { textAlternative: "Timeline alt." },
          content: { title: "Steps", events: [{ label: "One", detail: "Start" }] },
          a11y,
        }),
      ),
    ).toContain("Timeline alt.");
    expect(
      renderToStaticMarkup(
        React.createElement(VisualFlowInner, {
          props: { textAlternative: "Flow alt." },
          content: { title: "Process", nodes: [{ id: "a", label: "Begin" }], edges: [] },
          a11y,
        }),
      ),
    ).toContain("Flow alt.");
    expect(
      renderToStaticMarkup(
        React.createElement(MediaImageInner, {
          props: { altText: "Diagram alt." },
          content: { assetId: "asset_test", altText: "Diagram alt." },
          a11y,
        }),
      ),
    ).toContain("Diagram alt.");
  });
});
