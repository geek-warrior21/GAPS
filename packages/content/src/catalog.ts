/**
 * The browser-safe slice of the content package: concept and misconception catalogues only.
 * Client code imports this subpath so templates, lessons and courses stay out of first-load JS.
 */
export * from "./concepts";
export * from "./misconceptions";
