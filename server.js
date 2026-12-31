import express from "express";
import { openStore } from "./storage.js";
import { personalCards } from "./personal.js";
import { tokenMarket } from "./market.js";
import { createHash, randomUUID as uuid } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { categories, kinds, calcFees, repoPattern } from "./shared.js";
import {
  vibed,
  Problem,
  requireThat as check,
  repository,
  telegram,
} from "./providers.js";

const add = (xs) => xs.reduce((a, b) => a + b, 0);
const valid = (amount, min, max) =>
  Number.isSafeInteger(amount) && amount >= min && amount <= max;
const checkCosts = (costs) =>
  check(
    Array.isArray(costs) &&
      costs.length === 4 &&
      costs.every((c) => valid(c, 0, 10000000)) &&
      add(costs) > 0,
    "Enter a positive monthly budget.",
  );
const mask = (description) =>
  [
    "Railway",
    "Vercel",
    "Supabase",
    "OpenAI",
    "Anthropic",
    "GitHub",
    "Cloudflare",
    "Render",
    "AWS",
  ].find((n) => description?.toLowerCase().includes(n.toLowerCase())) ||
  "Private merchant";

export function createApp({
  file = "keepalive.sqlite",
  databaseUrl,
  pool,
  secure = process.env.SECURE_COOKIE === "1",
  provider = vibed(),
  configuration,
  verifyRepo = repository,
  alert = telegram,
  clock = Date.now,
  market = tokenMarket({ clock }),
} = {}) {
  const app = express();
  app.disable("x-powered-by");
  const {
    init,
    one,
    run,
    exists,
    save,
    get,
    projects,
    entry,
    store,
    order,
    providerOrder,
    stats,
    directory,
    limit,
    exclusive,
    close,
  } = openStore({ file, databaseUrl, pool, clock });
  const cards = personalCards({ one, run, exclusive, provider, clock });
  app.locals.close = close;
  app.use(async (req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
    });
    if (req.path.startsWith("/api/"))
      res.set("Cache-Control", "private, no-store");
    if (req.path.startsWith("/api/") || req.path.startsWith("/badge/"))
      await init();
    next();
  });
  app.get("/api/health", (req, res) =>
    res.json({
      status: "ok",
      storage: databaseUrl || pool ? "postgres" : "sqlite",
      payments: provider ? "sandbox" : "simulated",
      configuration,
    }),
  );
  async function notify(p) {
    const s = await stats(p);
    if (s.days > 7) {
      if (p.alerted) {
        delete p.alerted;
        await save(p);
      }
      return;
    }
    if (!p.alerted && (await alert({ ...p, ...s }).catch(() => false))) {
      p.alerted = true;
      await save(p);
    }
  }
  async function finish(p, o) {
    if (["completed", "failed", "expired", "underpaid"].includes(o.status))
      return;
    if (o.sandbox) {
      check(provider, "Sandbox not configured.", 503);
      const raw = await provider.status(o);
      const result = raw.payment || raw;
      check(result.id === o.provider, "Payment does not match the order.", 409);
      if (result.status !== "completed") {
        o.status = result.status || "processing";
        if (
          ["expired", "failed", "underpaid"].includes(o.status) &&
          p.pending === o.id
        ) {
          delete p.pending;
          await save(p);
        }
        await store(o);
        return;
      }
      check(
        result.card_id &&
          (!p.card || result.card_id === p.card) &&
          Math.round(result.amount_usd * 100) === o.amount,
        "Check payment amount and card before applying.",
        409,
      );
      p.card = result.card_id;
    } else p.card ||= "demo-" + p.id;
    await entry("order-" + o.id, p, o.user, "fund", o.amount, o.purpose);
    o.status = "completed";
    if (p.pending === o.id) delete p.pending;
    await save(p);
    await store(o);
    await notify(p);
  }
  async function sync(p) {
    check(provider && p.sandbox && p.card, "No sandbox virtual card.", 409);
    const rows = await provider.history(p.card);
    for (const t of rows) {
      if (!t.id || t.status !== "success") continue;
      const cents = Math.round(t.amount_usd * 100);
      if (!Number.isSafeInteger(cents) || !cents) continue;
      // Positive rows can also be card loads already accounted for through /payments.
      if (
        cents > 0 &&
        t.type !== "refund" &&
        !/\brefund\b/i.test(t.description)
      )
        continue;
      const date = Date.parse(t.date);
      await entry(
        "vibed-" + p.card + ":" + t.id,
        p,
        null,
        cents > 0 ? "refund" : "expense",
        cents,
        mask(t.description),
        Number.isFinite(date) ? date : clock(),
      );
    }
    await notify(p);
  }
  app.locals.receiveWebhook = async (raw, signature) => {
    check(provider, "Sandbox not configured.", 503);
    check(Buffer.isBuffer(raw) && raw.length, "Raw webhook body required.");
    check(provider.verify(raw, signature), "Invalid webhook.", 401);
    let event;
    try {
      event = JSON.parse(raw);
    } catch {
      throw new Problem("Invalid webhook JSON.");
    }
    check(typeof event?.id === "string" && event.id, "Missing event ID.");
    await init();
    // Dashboard pings may omit livemode. Keep their IDs separate from financial events.
    if (event.type === "test.ping") {
      await run(
        "INSERT INTO events VALUES(?) ON CONFLICT DO NOTHING",
        "ping:" + event.id,
      );
      return;
    }
    check(event.livemode === false, "Only sandbox events are accepted.");
    if (await exists("SELECT 1 FROM events WHERE id=?", event.id)) return;
    if (await cards.event(event)) return;
    if (event.type === "payment.completed") {
      const id = event.data?.payment?.id;
      const row = await providerOrder(id || "");
      if (row) {
        const o = JSON.parse(row.data);
        await exclusive(o.project, async () =>
          finish(await get(o.project), await order(o.id)),
        );
      }
    }
    if (event.type === "card.transaction" && event.data?.card_id) {
      const p = (await projects()).find(
        (p) => p.sandbox && p.card === event.data.card_id,
      );
      if (p) await exclusive(p.id, async () => sync(await get(p.id)));
    }
    await run("INSERT INTO events VALUES(?) ON CONFLICT DO NOTHING", event.id);
  };
  app.post(
    "/api/webhook",
    express.raw({ type: () => true, inflate: false }),
    async (req, res) => {
      await app.locals.receiveWebhook(req.body, req.get("X-Vibed-Signature"));
      res.sendStatus(204);
    },
  );
  app.get("/badge/:id.svg", async (req, res) => {
    const p = await get(req.params.id);
    const d = (await stats(p)).days;
    const label = (p.sandbox ? "sandbox" : "demo") + " · " + d + "d funded";
    res
      .set("Cache-Control", "public,max-age=60")
      .type("image/svg+xml")
      .send(
        `<svg xmlns="http://www.w3.org/2000/svg" width="250" height="26" role="img" aria-label="KeepAlive ${label}"><rect width="250" height="26" rx="6" fill="#141918"/><path stroke="#b7f46a" fill="none" stroke-width="2" d="M7 13h4l3-6 4 13 3-7h5"/><g font-family="Verdana,sans-serif" font-size="11"><text fill="white" x="31" y="17">KeepAlive</text><text fill="#b7f46a" x="100" y="17">${label}</text></g></svg>`,
      );
  });
  app.use("/api", express.json({ limit: "10kb" }), async (req, res, next) => {
    const write = req.method === "POST";
    if (write)
      check(
        req.is("application/json") &&
          req.body &&
          typeof req.body === "object" &&
          !Array.isArray(req.body) &&
          (!req.get("Origin") ||
            req.get("Origin") ===
              `${secure ? "https" : req.protocol}://${req.get("host")}`) &&
          (!req.get("Sec-Fetch-Site") ||
            req.get("Sec-Fetch-Site") === "same-origin"),
        "Invalid request.",
        403,
      );
    const ip =
      (process.env.VERCEL === "1" && req.get("x-vercel-forwarded-for")) ||
      req.ip;
    const key = createHash("sha256")
      .update(ip || "unknown")
      .digest("hex");
    if (write) {
      await limit("write:" + key, 60, 60000);
      if (req.path === "/card/issue") await limit("issue:" + key, 5, 3600000);
      if (req.path.endsWith("/token")) await limit("token:" + key, 15, 60000);
      if (req.path === "/projects" || req.path.endsWith("/verify"))
        await limit("create:" + key, 10, 3600000);
    }
    let id = req.headers.cookie?.match(
      /(?:^|; *)ka=([a-f0-9-]{36})(?:;|$)/,
    )?.[1];
    if (!id || !(await exists("SELECT id FROM sessions WHERE id=?", id))) {
      check(
        req.method === "GET" && req.path === "/state",
        "Refresh the project directory first.",
        401,
      );
      await limit("session:" + key, 120, 60000);
      id = uuid();
      await run("INSERT INTO sessions VALUES(?)", id);
      res.cookie("ka", id, {
        httpOnly: true,
        sameSite: "lax",
        secure,
        maxAge: 90 * 86400000,
      });
    }
    req.user = id;
    next();
  });
  app.get("/api/card", cards.read);
  app.get("/api/projects/:id/token", async (req, res) => {
    const p = await get(req.params.id);
    check(p.verified && p.mint, "No token linked.", 404);
    res.json(await market(p.mint));
  });
  app.post("/api/projects/:id/token", async (req, res) => {
    const { id } = req.params;
    const p = await get(id);
    check(p.owner === req.user, "Only the maintainer can do this.", 403);
    check(p.verified, "Verify the repository before linking a token.", 403);
    const mint = req.body?.mint;
    const token =
      mint === null
        ? null
        : await market(typeof mint === "string" ? mint.trim() : mint);
    await exclusive(id, async () => {
      const current = await get(id);
      check(
        current.mint === p.mint,
        "The token changed. Refresh the project.",
        409,
      );
      if (token) current.mint = token.mint;
      else delete current.mint;
      await save(current);
    });
    res.json({ ok: true });
  });
  app.post("/api/card/:op", cards.action);
  app.get("/api/state", async (req, res) => {
    res.json({
      projects: await directory(req.user, req.query.project),
      cardRevision:
        provider && req.query.card === "1"
          ? await cards.revision(req)
          : undefined,
      sandbox: !!provider,
      shared: !!(databaseUrl || pool),
    });
  });
  app.post("/api/projects", async (req, res) => {
    const { name, repo, kind, description, costs } = req.body;
    check(
      [name, repo, description].every(
        (x) => typeof x === "string" && x.trim().length >= 2,
      ) &&
        repoPattern.test(repo) &&
        name.length <= 45 &&
        description.length <= 160 &&
        kinds.includes(kind),
      "Enter a valid project name, owner/repository and description.",
    );
    checkCosts(costs);
    const p = {
      id: uuid(),
      name: name.trim(),
      repo,
      kind,
      description: description.trim(),
      costs,
      owner: req.user,
      proof: `keepalive-${uuid()}`,
      created: clock(),
      icon: kinds.indexOf(kind),
      sandbox: !!provider,
    };
    await exclusive("keepalive:create", async () => {
      const all = await projects();
      check(
        all.length < 250 && all.filter((x) => x.owner === req.user).length < 10,
        "Demo project limit reached.",
        429,
      );
      await save(p);
    });
    res.json({ id: p.id });
  });
  app.post("/api/projects/:id/:op", async (req, res) => {
    const { id, op } = req.params;
    const prepared = await exclusive(id, async () => {
      const p = await get(id),
        user = req.user,
        b = req.body;
      if (op === "save") {
        if (b.saved)
          await run(
            "INSERT INTO saves VALUES(?,?) ON CONFLICT DO NOTHING",
            user,
            id,
          );
        else
          await run('DELETE FROM saves WHERE "user"=? AND project=?', user, id);
        return { ok: true };
      }
      if (op === "quote") {
        check(
          valid(b.amount, 500, 100000) &&
            ["General", ...categories].includes(b.purpose),
          "Choose $5 to $1,000 and a purpose.",
        );
        if (p.pending) {
          const prior = await order(p.pending);
          if (prior.sandbox) await finish(p, prior);
          if (p.pending) {
            check(
              prior.user === user,
              "The first card checkout is pending. Try later.",
              409,
            );
            check(
              prior.amount === b.amount && prior.purpose === b.purpose,
              "Finish the first checkout with its original amount.",
              409,
            );
            return { id: prior.id, total: prior.total, first: true };
          }
        }
        const o = {
          id: uuid(),
          project: id,
          user,
          amount: b.amount,
          purpose: b.purpose,
          status: "waiting",
          sandbox: !!p.sandbox,
        };
        if (p.sandbox) {
          check(provider, "Sandbox unavailable.", 503);
          const quote = await provider.quote(p, o);
          check(
            quote.id &&
              quote.pay_currency === "USDC" &&
              quote.pay_network === "solana" &&
              Number(quote.pay_amount) >= b.amount / 100,
            "Unexpected funding quote.",
            502,
          );
          o.total = Math.round(Number(quote.pay_amount) * 100);
          o.provider = quote.id;
          if (!p.card) {
            p.pending = o.id;
            await save(p);
          }
        } else o.total = o.amount + calcFees(o.amount, !p.card);
        await store(o);
        return { id: o.id, total: o.total, first: !p.card };
      }
      if (op === "pay") {
        const o = await order(b.id || "");
        check(
          o.user === user && o.project === id,
          "Order does not belong to this session.",
          403,
        );
        if (!o.sandbox && p.card && o.status !== "completed")
          check(
            o.total === o.amount + calcFees(o.amount, false),
            "The card was issued since your quote. Refresh for a lower fee.",
            409,
          );
        await finish(p, o);
        if (o.sandbox && o.status === "waiting") {
          return async () => {
            let failure;
            try {
              await provider.pay(o);
            } catch (error) {
              failure = error;
            }
            return exclusive(id, async () => {
              const current = await order(o.id);
              await finish(await get(id), current);
              if (failure && current.status === "waiting") throw failure;
              return { status: current.status };
            });
          };
        }
        return { status: o.status };
      }
      check(p.owner === user, "Only the maintainer can do this.", 403);
      if (op === "budget") {
        checkCosts(b.costs);
        p.costs = b.costs;
        await save(p);
        await notify(p);
      } else if (op === "verify") {
        const verified = await verifyRepo(p);
        if (databaseUrl || pool)
          await run(
            "SELECT pg_advisory_xact_lock(hashtext(?))",
            "keepalive:verify",
          );
        check(
          !(await projects()).some(
            (x) =>
              x.verified &&
              x.repo.toLowerCase() === p.repo.toLowerCase() &&
              x.id !== id,
          ),
          "Repository already verified.",
          409,
        );
        Object.assign(p, verified);
        await save(p);
      } else if (op === "sync") await sync(p);
      else if (op === "purchase") {
        const { merchant, amount, requestId } = b;
        check(
          [
            "Railway",
            "Vercel",
            "Supabase",
            "OpenAI",
            "Anthropic",
            "Cloudflare",
            "GitHub",
          ].includes(merchant) &&
            valid(amount, 1, 100000) &&
            typeof requestId === "string" &&
            /^[a-f0-9-]{36}$/.test(requestId),
          "Check merchant and purchase amount.",
        );
        const key = `buy-${id}-${requestId}`;
        if (!(await exists("SELECT 1 FROM events WHERE id=?", key))) {
          check(
            p.card && (await stats(p)).balance >= amount,
            "Not enough virtual card balance.",
          );
          if (p.sandbox) {
            check(provider, "Sandbox unavailable.", 503);
            check(
              !p.charge || p.charge.until <= clock(),
              "A test purchase is processing. Refresh charges shortly.",
              409,
            );
            p.charge = { key, until: clock() + 30000 };
            await save(p);
            return async () => {
              let failure;
              try {
                await provider.buy(p.card, merchant, amount, key);
              } catch (error) {
                failure = error;
              }
              await exclusive(id, async () => {
                const current = await get(id);
                if (current.charge?.key === key) {
                  delete current.charge;
                  await save(current);
                }
                if (!failure) {
                  await sync(current);
                  await run(
                    "INSERT INTO events VALUES(?) ON CONFLICT DO NOTHING",
                    key,
                  );
                }
              });
              if (failure) throw failure;
              return { ok: true };
            };
          } else await entry(key, p, null, "expense", -amount, merchant);
          await run("INSERT INTO events VALUES(?) ON CONFLICT DO NOTHING", key);
          if (!p.sandbox) await notify(p);
        }
      } else throw new Problem("Unknown action.", 404);
      return { ok: true };
    });
    // The sandbox can synchronously deliver a signed callback that needs this project lock.
    res.json(typeof prepared === "function" ? await prepared() : prepared);
  });
  app.use("/api", (req, res) =>
    res.status(404).json({ error: "Route not found." }),
  );
  app.use((err, req, res, next) => {
    if (err.retryAfter) res.set("Retry-After", String(err.retryAfter));
    const bodyError =
      err.type === "entity.parse.failed" || err.type === "entity.too.large";
    res
      .status(
        err instanceof Problem ? err.status : bodyError ? err.status : 503,
      )
      .json({
        error:
          err instanceof Problem
            ? err.message
            : bodyError
              ? "Invalid request body."
              : "Service unavailable. Please retry.",
      });
  });
  app.use(express.static(resolve("dist")));
  app.get("/card", (req, res) => res.sendFile(resolve("dist/index.html")));
  app.get("/project/:id", (req, res) =>
    res.sendFile(resolve("dist/index.html")),
  );
  app.get("/activity", (req, res) => res.sendFile(resolve("dist/index.html")));
  app.get("/my-projects", (req, res) =>
    res.sendFile(resolve("dist/index.html")),
  );
  return app;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const port = Number(process.env.PORT || 3000);
  createApp({ databaseUrl: process.env.DATABASE_URL }).listen(
    port,
    process.env.HOST || "127.0.0.1",
    () => console.log(`KeepAlive on port ${port}`),
  );
}
