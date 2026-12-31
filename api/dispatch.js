import { createApp } from "../server.js";
import { sandboxSettings } from "../providers.js";

let app;
export default function handler(req, res) {
  const url = new URL(req.url, "https://keepalive.invalid");
  const path =
    url.pathname === "/api/dispatch"
      ? "/" + (url.searchParams.get("route") || "")
      : url.pathname;
  url.searchParams.delete("route");
  res.setHeader("Cache-Control", "private, no-store");
  if (
    !/^\/(?:api\/(?:state|health|card(?:\/[a-z]+)?|projects(?:\/[\w-]+\/[a-z]+)?)|badge\/[\w-]+\.svg)$/.test(
      path,
    )
  ) {
    res.statusCode = 404;
    return res.end();
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (
    !databaseUrl &&
    !process.env.VIBED_API_KEY &&
    process.env.KEEPALIVE_MODE === "browser"
  ) {
    const ok =
      req.method === "GET" && (path === "/api/health" || path === "/api/state");
    res.statusCode = ok ? 200 : 503;
    res.setHeader("Content-Type", "application/json");
    return res.end(
      JSON.stringify(
        ok
          ? {
              status: "ok",
              browser: true,
              storage: "browser",
              payments: "simulated",
            }
          : { error: "Shared storage is not configured." },
      ),
    );
  }
  if (!databaseUrl) {
    res.statusCode = 503;
    return res.end('{"error":"Database not configured."}');
  }
  app ??= createApp({ databaseUrl, secure: true, ...sandboxSettings() });
  req.url = path + url.search;
  return app(req, res);
}
