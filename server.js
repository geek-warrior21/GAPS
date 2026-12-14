"use strict";
// Gaps on Hostinger (docs/DEPLOY.md): framework "Other", entry file server.js, Node 22.
process.env.HOSTNAME = process.env.GAPS_BIND_HOST || "0.0.0.0";
import("./apps/web/server.js").catch((err) => {
  console.error(JSON.stringify({ level: "error", event: "server.start_failed", error: String(err && err.message) }));
  process.exit(1);
});
