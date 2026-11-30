import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StudentShell } from "./StudentShell";

let mockPathname = "/home";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

describe("StudentShell & Header navigation chrome", () => {
  it("renders mobile top bar, bottom 4 tabs, desktop nav without Sign out, and --ground page surface", () => {
    mockPathname = "/home";
    const html = renderToStaticMarkup(
      React.createElement(
        StudentShell,
        { displayName: "Meera", sparksTotal: 160 },
        React.createElement("main", null, "Page body"),
      ),
    );

    expect(html).toContain("bg-ground");
    expect(html).not.toContain("Sign out");
    expect(html).toContain("Hi Meera");
    expect(html).toContain('href="/profile"');
    expect(html).toContain('href="/solve"');
    expect(html).toContain(">Solve<");
    expect(html).toContain(">Solve with me<");
    expect(html).toContain(">gaps<");
    expect(html).toContain('aria-label="160 Sparks"');
    expect(html).toContain('data-testid="student-scroll-container"');
    expect(html).toContain("overflow-y-auto");

    // Bottom bar exact icons
    expect(html).toContain("M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z");
    expect(html).toContain("M3.6 9h16.8M3.6 15h16.8");
    expect(html).toContain("M5 21V4");
    expect(html).toContain("M8.4 6.4l7.1 1.2M16.4 10l-4.8 6M6.7 8.4l2.5 7.2");

    // Bottom labels match Home, Worlds, Play, My Map
    expect(html).toContain(">Worlds<");
    expect(html).toContain(">My Map<");

    // Active /home has aria-current="page" in desktop and mobile nav
    const anchors = html.match(/<a\b[^>]*>/g) ?? [];
    const activeHomeLinks = anchors.filter(
      (tag) => tag.includes('href="/home"') && tag.includes('aria-current="page"'),
    );
    expect(activeHomeLinks).toHaveLength(2);
  });

  it("updates active aria-current='page' cleanly for Worlds, Play, and My Map routes", () => {
    for (const route of ["/worlds", "/play", "/map"]) {
      mockPathname = route;
      const html = renderToStaticMarkup(
        React.createElement(
          StudentShell,
          { displayName: "Aarav", sparksTotal: 45 },
          React.createElement("main", null, "Route body"),
        ),
      );
      const anchors = html.match(/<a\b[^>]*>/g) ?? [];
      const activeRouteLinks = anchors.filter(
        (tag) => tag.includes(`href="${route}"`) && tag.includes('aria-current="page"'),
      );
      const activeHomeLinks = anchors.filter(
        (tag) => tag.includes('href="/home"') && tag.includes('aria-current="page"'),
      );
      expect(activeRouteLinks).toHaveLength(2);
      expect(activeHomeLinks).toHaveLength(0);
    }
  });

  it("hides shell navigation bars on focused quest/boss/lesson views", () => {
    mockPathname = "/session";
    const html = renderToStaticMarkup(
      React.createElement(
        StudentShell,
        { displayName: "Meera", sparksTotal: 160, hideShellBars: true },
        React.createElement("main", null, "Quest session"),
      ),
    );
    expect(html).toContain("bg-ground");
    expect(html).not.toContain("<header");
    expect(html).not.toContain('data-testid="mobile-bottom-nav"');
  });
});
