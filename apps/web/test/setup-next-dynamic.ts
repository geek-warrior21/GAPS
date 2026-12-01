import React from "react";
import { beforeAll, vi } from "vitest";

/**
 * Vitest stand-in for next/dynamic. In a Next server render a code-split component resolves
 * before the HTML is sent; a bare react-dom/server render in a test cannot wait for it. This shim
 * starts every loader when the module that calls dynamic() is imported and resolves them all
 * before the tests run, so components render exactly as Next renders them on the server.
 */
const pending: Promise<unknown>[] = [];

vi.mock("next/dynamic", () => ({
  default: (
    loader: () => Promise<unknown>,
    options?: { loading?: React.ComponentType },
  ): React.ComponentType<Record<string, unknown>> => {
    let Loaded: React.ComponentType<Record<string, unknown>> | null = null;
    pending.push(
      loader().then((mod) => {
        const resolved =
          mod && typeof mod === "object" && "default" in mod
            ? (mod as { default: unknown }).default
            : mod;
        Loaded = resolved as React.ComponentType<Record<string, unknown>>;
      }),
    );
    function DynamicShim(props: Record<string, unknown>) {
      if (Loaded) return React.createElement(Loaded, props);
      return options?.loading ? React.createElement(options.loading) : null;
    }
    return DynamicShim;
  },
}));

beforeAll(async () => {
  // Screen components load through their own registry loader; warm them all so a bare server
  // render shows each component exactly as a mounted Screen does once its chunk is loaded.
  const registry = await import("../components/screen/registry-map");
  await registry.preloadScreenComponents();
  // Loaders can register further loaders when their modules import other dynamic() users.
  for (let settled = 0; settled < pending.length; settled = pending.length) {
    await Promise.all(pending.slice(settled));
  }
});
