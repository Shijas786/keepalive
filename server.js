import express from "express";
import { DatabaseSync } from "node:sqlite";
import { randomUUID as uuid } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  categories,
  kinds,
  days,
  examples,
  calcFees,
  repoPattern,
} from "./shared.js";
import {
  vibed,
  Problem,
  requireThat as check,
  repository,
  telegram,
} from "./providers.js";

const DAY = 86400000;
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
  provider = vibed(),
  verifyRepo = repository,
  alert = telegram,
  clock = Date.now,
} = {}) {
  const app = express();
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS saves(user TEXT, project TEXT, PRIMARY KEY(user,project));
 CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, project TEXT,user TEXT, data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY, project TEXT,user TEXT,kind TEXT,amount INTEGER,label TEXT,time INTEGER);`);
  app.locals.close = () => db.close();
  const query = (sql) => db.prepare(sql);
  const save = (p) =>
    query("INSERT OR REPLACE INTO projects VALUES(?,?)").run(
      p.id,
      JSON.stringify(p),
    );
  const get = (id) => {
    const row = query("SELECT data FROM projects WHERE id=?").get(id);
    check(row, "Project not found.", 404);
    return JSON.parse(row.data);
  };
  const projects = () =>
    query("SELECT data FROM projects")
      .all()
      .map((r) => JSON.parse(r.data));
  const entry = (id, p, user, kind, amount, label, time = clock()) =>
    query("INSERT OR IGNORE INTO ledger VALUES(?,?,?,?,?,?,?)").run(
      id,
      p.id,
      user,
      kind,
      amount,
      label,
      time,
    );
  const store = (o) =>
    query("INSERT OR REPLACE INTO orders VALUES(?,?,?,?)").run(
      o.id,
      o.project,
      o.user,
      JSON.stringify(o),
    );
  const order = (id) => {
    const row = query("SELECT data FROM orders WHERE id=?").get(id);
    check(row, "Order not found.", 404);
    return JSON.parse(row.data);
  };
  const locked = new Set();
  async function exclusive(id, fn) {
    check(!locked.has(id), "Project is updating. Try again in a moment.", 409);
    locked.add(id);
    try {
      return await fn();
    } finally {
      locked.delete(id);
    }
  }
  const tx = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      fn();
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
  const now = clock();
  tx(() =>
    examples.forEach(
      ([id, name, repo, k, description, usd, balance, backers, icon]) => {
        if (query("SELECT 1 FROM projects WHERE id=?").get(id)) return;
        const p = {
          id,
          name,
          repo,
          kind: kinds[k],
          description,
          costs: usd.map((c) => 100 * c),
          backers,
          icon,
          sample: true,
          card: "example-" + id,
          created: now - 32 * DAY,
        };
        save(p);
        entry(
          uuid(),
          p,
          null,
          "fund",
          balance * 100 + add(p.costs),
          "Community funding",
          now - 29 * DAY,
        );
        p.costs.forEach((cost, i) => {
          if (cost)
            entry(
              uuid(),
              p,
              null,
              "expense",
              -cost,
              ["Railway", "Supabase", "OpenAI", "GitHub"][i],
              now - (i + 1) * DAY,
            );
        });
      },
    ),
  );
  function stats(p) {
    const r =
      query(`SELECT coalesce(sum(amount),0) balance,coalesce(sum(CASE WHEN kind='fund' THEN amount ELSE 0 END),0) funded,
    count(distinct CASE WHEN kind='fund' THEN user END) backers FROM ledger WHERE project=?`).get(
        p.id,
      );
    const monthly = add(p.costs);
    return {
      ...r,
      backers: r.backers + (p.backers || 0),
      monthly,
      days: days(Math.max(0, r.balance), monthly),
    };
  }
  function view(p, user) {
    const { owner, card, proof, pending, ...safe } = p;
    const prior = pending ? order(pending) : null;
    const checkout =
      prior?.user === user
        ? {
            id: prior.id,
            amount: prior.amount,
            total: prior.total,
            purpose: prior.purpose,
            status: prior.status,
            first: true,
          }
        : null;
    return {
      ...safe,
      checkout,
      ...stats(p),
      issued: !!card,
      mine: user === owner,
      proof: user === owner && !p.verified ? proof : undefined,
      saved: !!query("SELECT 1 FROM saves WHERE project=? AND user=?").get(
        p.id,
        user,
      ),
      receipts: query(
        "SELECT kind,amount,label,time,user=? AS mine FROM ledger WHERE project=? ORDER BY time DESC,rowid DESC",
      ).all(user, p.id),
    };
  }
  async function notify(p) {
    const s = stats(p);
    if (s.days > 7) {
      if (p.alerted) {
        delete p.alerted;
        save(p);
      }
      return;
    }
    if (!p.alerted && (await alert({ ...p, ...s }).catch(() => false))) {
      p.alerted = true;
      save(p);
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
          save(p);
        }
        store(o);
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
    tx(() => {
      entry("order-" + o.id, p, o.user, "fund", o.amount, o.purpose);
      o.status = "completed";
      if (p.pending === o.id) delete p.pending;
      save(p);
      store(o);
    });
    await notify(p);
  }
  async function sync(p) {
    check(provider && p.sandbox && p.card, "No sandbox virtual card.", 409);
    const rows = await provider.history(p.card);
    tx(() => {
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
        entry(
          "vibed-" + p.card + ":" + t.id,
          p,
          null,
          cents > 0 ? "refund" : "expense",
          cents,
          mask(t.description),
          Number.isFinite(date) ? date : clock(),
        );
      }
    });
    await notify(p);
  }
  app.post(
    "/api/webhook",
    express.raw({ type: "application/json" }),
    async (req, res) => {
      check(
        provider?.verify(req.body, req.get("X-Vibed-Signature")),
        "Invalid webhook.",
        401,
      );
      const event = JSON.parse(req.body);
      check(
        event.livemode === false && typeof event.id === "string",
        "Only sandbox events are accepted.",
      );
      if (query("SELECT 1 FROM events WHERE id=?").get(event.id))
        return res.sendStatus(204);
      if (event.type === "payment.completed") {
        const id = event.data?.payment?.id;
        const row = query(
          "SELECT data FROM orders WHERE json_extract(data,'$.provider')=?",
        ).get(id || "");
        if (row) {
          const o = JSON.parse(row.data);
          await exclusive(o.project, () => finish(get(o.project), order(o.id)));
        }
      }
      if (event.type === "card.transaction" && event.data?.card_id) {
        const p = projects().find(
          (p) => p.sandbox && p.card === event.data.card_id,
        );
        if (p) await exclusive(p.id, () => sync(p));
      }
      query("INSERT OR IGNORE INTO events VALUES(?)").run(event.id);
      res.sendStatus(204);
    },
  );
  app.get("/badge/:id.svg", (req, res) => {
    const p = get(req.params.id);
    const d = stats(p).days;
    const label = (p.sandbox ? "sandbox" : "demo") + " · " + d + "d funded";
    res
      .set("Cache-Control", "public,max-age=60")
      .type("image/svg+xml")
      .send(
        `<svg xmlns="http://www.w3.org/2000/svg" width="250" height="26" role="img" aria-label="KeepAlive ${label}"><rect width="250" height="26" rx="6" fill="#141918"/><path stroke="#b7f46a" fill="none" stroke-width="2" d="M7 13h4l3-6 4 13 3-7h5"/><g font-family="Verdana,sans-serif" font-size="11"><text fill="white" x="31" y="17">KeepAlive</text><text fill="#b7f46a" x="100" y="17">${label}</text></g></svg>`,
      );
  });
  app.use("/api", express.json({ limit: "10kb" }), (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method === "POST")
      check(
        req.is("application/json") &&
          req.body &&
          typeof req.body === "object" &&
          (!req.get("Origin") ||
            req.get("Origin").split("/")[2] === req.get("host")),
        "Invalid request.",
        403,
      );
    let id = req.headers.cookie?.match(
      /(?:^|; *)ka=([a-f0-9-]{36})(?:;|$)/,
    )?.[1];
    if (!id || !query("SELECT id FROM sessions WHERE id=?").get(id)) {
      check(req.method === "GET", "Refresh the project directory first.", 401);
      id = uuid();
      query("INSERT INTO sessions VALUES(?)").run(id);
      res.cookie("ka", id, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.SECURE_COOKIE === "1",
        maxAge: 90 * DAY,
      });
    }
    req.user = id;
    next();
  });
  app.get("/api/state", (req, res) => {
    const all = projects().sort(
      (a, b) =>
        Number(!!a.sample) - Number(!!b.sample) || b.created - a.created,
    );
    res.json({
      projects: all.map((p) => view(p, req.user)),
      sandbox: !!provider,
    });
  });
  app.post("/api/projects", (req, res) => {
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
    save(p);
    res.json({ id: p.id });
  });
  app.post("/api/projects/:id/:op", async (req, res) => {
    const { id, op } = req.params;
    await exclusive(id, async () => {
      const p = get(id),
        user = req.user,
        b = req.body;
      if (op === "save") {
        if (b.saved)
          query("INSERT OR IGNORE INTO saves VALUES(?,?)").run(user, id);
        else
          query("DELETE FROM saves WHERE user=? AND project=?").run(user, id);
        return res.json({ ok: true });
      }
      if (op === "quote") {
        check(
          valid(b.amount, 500, 100000) &&
            ["General", ...categories].includes(b.purpose),
          "Choose $5 to $1,000 and a purpose.",
        );
        if (p.pending) {
          const prior = order(p.pending);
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
            return res.json({ id: prior.id, total: prior.total, first: true });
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
            save(p);
          }
        } else o.total = o.amount + calcFees(o.amount, !p.card);
        store(o);
        return res.json({ id: o.id, total: o.total, first: !p.card });
      }
      if (op === "pay") {
        const o = order(b.id || "");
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
          await provider.pay(o);
          await finish(p, o);
        }
        return res.json({ status: o.status });
      }
      check(p.owner === user, "Only the maintainer can do this.", 403);
      if (op === "budget") {
        checkCosts(b.costs);
        p.costs = b.costs;
        save(p);
        await notify(p);
      } else if (op === "verify") {
        const verified = await verifyRepo(p);
        check(
          !projects().some(
            (x) =>
              x.verified &&
              x.repo.toLowerCase() === p.repo.toLowerCase() &&
              x.id !== id,
          ),
          "Repository already verified.",
          409,
        );
        Object.assign(p, verified);
        save(p);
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
        if (!query("SELECT 1 FROM events WHERE id=?").get(key)) {
          check(
            p.card && stats(p).balance >= amount,
            "Not enough virtual card balance.",
          );
          if (p.sandbox) {
            check(provider, "Sandbox unavailable.", 503);
            await provider.buy(p.card, merchant, amount, key);
            await sync(p);
          } else entry(key, p, null, "expense", -amount, merchant);
          query("INSERT OR IGNORE INTO events VALUES(?)").run(key);
          if (!p.sandbox) await notify(p);
        }
      } else throw new Problem("Unknown action.", 404);
      res.json({ ok: true });
    });
  });
  app.use("/api", (err, req, res, next) =>
    res.status(err instanceof Problem ? err.status : 502).json({
      error:
        err instanceof Problem
          ? err.message
          : "Request failed. Check configuration and try again.",
    }),
  );
  app.use(express.static(resolve("dist")));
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
  createApp().listen(port, process.env.HOST || "127.0.0.1", () =>
    console.log(`KeepAlive on port ${port}`),
  );
}
