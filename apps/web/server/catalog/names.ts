/**
 * Catalog names, pure: no file system or database. Route handlers import this rather than
 * ./store, whose file helpers (./files) walk up from process.cwd() and would make Next's
 * output tracing copy the whole app folder into the standalone build.
 */

/** A catalog topic's display title: the plan title with its class. */
export function catalogDisplayTitle(topic: {
  readonly title: string;
  readonly level: string;
}): string {
  return `${topic.title} (Class ${topic.level})`;
}

/** The catalog course id for a slug, the same in every database. */
export function catalogCourseId(slug: string): string {
  return `CAT-${slug.toUpperCase().replace(/[^A-Z0-9]+/g, "-")}`.slice(0, 80);
}
