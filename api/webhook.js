import { createApp } from "../server.js";
import { Problem, sandboxSettings } from "../providers.js";

let app;
function productionApp() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Problem("Database not configured.", 503);
  return (app ??= createApp({
    databaseUrl,
    secure: true,
    ...sandboxSettings(),
  }));
}

export function webhookEndpoint(getApp) {
  return {
    async fetch(request) {
      const headers = { "Cache-Control": "no-store" };
      if (request.method !== "POST")
        return new Response(null, {
          status: 405,
          headers: { ...headers, Allow: "POST" },
        });
      try {
        // Vibed signs the wire bytes, not a serialization of Vercel's parsed JSON.
        const limit = 100 * 1024;
        if (Number(request.headers.get("content-length")) > limit)
          throw new Problem("Webhook too large.", 413);
        const raw = Buffer.from(await request.arrayBuffer());
        if (raw.length > limit) throw new Problem("Webhook too large.", 413);
        await getApp().locals.receiveWebhook(
          raw,
          request.headers.get("x-vibed-signature"),
        );
        return new Response(null, { status: 204, headers });
      } catch (error) {
        const known = error instanceof Problem;
        return Response.json(
          { error: known ? error.message : "Webhook unavailable." },
          { status: known ? error.status : 503, headers },
        );
      }
    },
  };
}

export default webhookEndpoint(productionApp);
