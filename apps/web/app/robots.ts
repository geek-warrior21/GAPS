import type { MetadataRoute } from "next";

/** Session 10: the invite-only pilot asks every crawler to stay out (pages also carry noindex). */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}
