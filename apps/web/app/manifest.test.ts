import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "./manifest";

const APP_DIR = path.resolve(import.meta.dirname);
const PUBLIC_DIR = path.resolve(APP_DIR, "../public");

describe("PWA manifest and brand icon assets", () => {
  it("returns 4 separate icons with exact purposes and all servable icon files exist on disk", () => {
    const data = manifest();
    expect(data.name).toBe("Gaps");
    expect(data.short_name).toBe("Gaps");
    expect(data.start_url).toBe("/?source=pwa");
    expect(data.background_color).toBe("#f8f6f2");
    expect(data.theme_color).toBe("#4f46e5");

    const icons = data.icons ?? [];
    expect(icons).toHaveLength(4);
    expect(icons).toEqual([
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/icon-maskable-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ]);

    for (const icon of icons) {
      expect(icon.purpose).not.toBe("any maskable");
      const filePath = path.join(PUBLIC_DIR, icon.src.replace(/^\//, ""));
      expect(fs.existsSync(filePath), `missing ${filePath}`).toBe(true);
      expect(fs.statSync(filePath).size).toBeGreaterThan(0);
    }

    for (const extra of [
      "/icons/apple-touch-icon.png",
      "/icons/logo-256.png",
      "/icons/favicon-16.png",
      "/icons/favicon-32.png",
    ]) {
      const filePath = path.join(PUBLIC_DIR, extra.replace(/^\//, ""));
      expect(fs.existsSync(filePath), `missing ${filePath}`).toBe(true);
      expect(fs.statSync(filePath).size).toBeGreaterThan(0);
    }

    expect(fs.existsSync(path.join(APP_DIR, "favicon.ico"))).toBe(true);
    expect(fs.existsSync(path.join(PUBLIC_DIR, "icons/logo-1024.png"))).toBe(false);
  });
});
