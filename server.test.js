import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createApp } from "./server.js";
import { vibed, repository, telegram } from "./providers.js";
import { calcFees } from "./shared.js";

const project = {
  name: "Example",
  repo: "owner/example",
  description: "Sample app",
  kind: "Developer tools",
  costs: [2000, 0, 0, 0],
};
async function fixture(t, options = {}) {
  const app = createApp({ file: ":memory:", provider: null, ...options });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    app.locals.close();
  });
  const base = "http://127.0.0.1:" + server.address().port;
  async function client() {
    const session = await fetch(base + "/api/state");
    const cookie = session.headers.get("set-cookie").split(";")[0];
    return async (path, body, status = 200) => {
      const r = await fetch(base + "/api/" + path, {
        method: body ? "POST" : "GET",
        headers: { Cookie: cookie, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const out = await r.json();
      assert.equal(r.status, status, JSON.stringify(out.error));
      return out;
    };
  }
  const owner = await client(),
    guest = await client();
  const { id } = await owner("projects", project);
  const prefix = "projects/" + id + "/";
  const view = async (c = owner) =>
    (await c("state")).projects.find((p) => p.id === id);
  return { base, owner, guest, view, prefix, id };
}
test("ownership, funds, badge, costs, privacy, double clicks, and alert rearming", async (t) => {
  let alerts = 0;
  const { guest, owner, prefix, id, view, base } = await fixture(t, {
    alert: async () => {
      alerts++;
      return true;
    },
  });
  assert.equal((await view(guest)).proof, undefined);
  assert.ok((await view()).proof);
  await guest(prefix + "budget", { costs: [5, 1, 0, 0] }, 403);
  await owner(prefix + "budget", { costs: [0, 0, 0, 0] }, 400);
  await guest(prefix + "quote", { amount: 499, purpose: "Hosting" }, 400);
  const q = await guest(prefix + "quote", { amount: 2000, purpose: "Hosting" });
  assert.equal(q.total, 3091);
  await owner(prefix + "pay", q, 403);
  await guest(prefix + "pay", q);
  await guest(prefix + "pay", q);
  assert.equal((await view()).balance, 2000);
  assert.equal((await view()).backers, 1);
  assert.equal((await view()).days, 30);
  assert.match(
    await (await fetch(base + "/badge/" + id + ".svg")).text(),
    /30d funded/,
  );
  const b = { merchant: "Railway", amount: 1600, requestId: randomUUID() };
  await guest(prefix + "purchase", b, 403);
  await owner(prefix + "purchase", b);
  await owner(prefix + "purchase", b);
  assert.equal((await view()).balance, 400);
  assert.equal(alerts, 1);
  await owner(prefix + "purchase", { ...b, requestId: randomUUID() }, 400);
  const q2 = await guest(prefix + "quote", {
    amount: 2000,
    purpose: "General",
  });
  assert.equal(q2.total, 2086);
  await guest(prefix + "pay", q2);
  await owner(prefix + "budget", { costs: [20000, 0, 0, 0] });
  assert.equal(alerts, 2);
  await guest(prefix + "save", { saved: true });
  assert.equal((await view(guest)).saved, true);
  assert.equal((await view()).saved, false);
  assert.equal(calcFees(5000, true), 1205);
});
test("sandbox: reconcile payment and charge webhook replays without exposing card identifiers", async (t) => {
  let charges = [],
    state = "waiting",
    order,
    payCalls = 0;
  const provider = vibed(
    { VIBED_API_KEY: "vbd_test_example", VIBED_WEBHOOK_SECRET: "test" },
    async (url, opts) => {
      const path = new URL(url).pathname;
      let data;
      if (path.endsWith("/payments")) {
        order = JSON.parse(opts.body);
        data = {
          id: "p1",
          pay_currency: "USDC",
          pay_network: "solana",
          pay_amount: "30.91",
        };
      } else if (path.endsWith("/pay")) {
        payCalls++;
        state = "processing";
        data = { ok: true };
      } else if (path.endsWith("/p1"))
        data = { status: state, id: "p1", card_id: "testcard", amount_usd: 20 };
      else if (path.endsWith("/transactions")) data = { data: charges };
      else throw Error("Unexpected request");
      return Response.json({ livemode: false, ...data });
    },
  );
  const { guest, owner, view, prefix, base } = await fixture(t, { provider });
  const payment = await guest(prefix + "quote", {
    amount: 2000,
    purpose: "Database",
  });
  assert.equal(order.card_type, "online");
  assert.equal((await view(guest)).checkout.id, payment.id);
  assert.equal((await view(owner)).checkout, null);
  assert.equal((await guest(prefix + "pay", payment)).status, "processing");
  assert.equal((await view()).balance, 0);
  assert.equal(payCalls, 1);
  async function webhook(body, good = true) {
    const raw = JSON.stringify({ livemode: false, ...body });
    const sig = createHmac("sha256", "test").update(raw).digest("hex");
    return (
      await fetch(base + "/api/webhook", {
        method: "POST",
        body: raw,
        headers: {
          "content-type": "application/json",
          "X-Vibed-Signature": good ? sig : "bad",
        },
      })
    ).status;
  }
  const paid = {
    id: "pay",
    type: "payment.completed",
    data: { payment: { id: "p1" } },
  };
  assert.equal(await webhook(paid, false), 401);
  state = "completed";
  assert.equal(await webhook(paid), 204);
  assert.equal(await webhook(paid), 204);
  assert.equal((await view()).balance, 2000);
  const tx = {
    id: "charge",
    type: "card.transaction",
    data: { card_id: "testcard" },
  };
  charges = [
    { id: 1, description: "Top up", amount_usd: 20, status: "success" },
    {
      id: 2,
      description: "Railway user data",
      amount_usd: -10,
      status: "success",
    },
    { id: 3, description: "X", amount_usd: -5, status: "declined" },
  ];
  await webhook(tx);
  await webhook(tx);
  await owner(prefix + "sync", {});
  const shown = await view(guest);
  assert.equal(shown.balance, 1000);
  assert.doesNotMatch(JSON.stringify(shown), /testcard|user data/);
  charges.push({ id: 4, type: "refund", amount_usd: 10, status: "success" });
  await owner(prefix + "sync", {});
  assert.equal((await view()).balance, 2000);
});
test("GitHub proof and Telegram alert stay opt-in", async () => {
  assert.throws(() => vibed({ VIBED_API_KEY: "non-test" }));
  const mock = async (url) =>
    url.endsWith("/readme")
      ? new Response("marker")
      : Response.json({ full_name: "owner/example" });
  await assert.rejects(repository({ ...project, proof: "wrong" }, mock));
  assert.equal(
    (await repository({ ...project, proof: "marker" }, mock)).verified,
    true,
  );
  assert.equal(await telegram({ id: "abc" }, {}), false);
  assert.equal(
    await telegram(
      { id: "abc", days: 6, name: "Example" },
      {
        TELEGRAM_PROJECT: "abc",
        TELEGRAM_BOT_TOKEN: "example",
        TELEGRAM_CHAT_ID: "demo",
      },
      async (url, o) => {
        assert.match(JSON.parse(o.body).text, /6 estimated days/);
        return Response.json({ ok: true });
      },
    ),
    true,
  );
});

test("Postgres: durable session ownership, shared link, receipt replay, limits and badges", async (t) => {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  t.after(() => db.close());
  const pool = {
    query: (sql, args) => db.query(sql, args),
    connect: async () => ({ query: pool.query, release() {} }),
    end() {},
  };
  const { owner, guest, base, id, prefix, view } = await fixture(t, { pool });
  assert.equal((await guest("state")).projects.length, 9);
  const shared = () =>
    guest("state?project=" + id).then((s) =>
      s.projects.find((p) => p.id === id),
    );
  assert.equal((await shared()).mine, false);
  assert.equal((await shared()).proof, undefined);
  const quote = await guest(prefix + "quote", {
    amount: 2500,
    purpose: "Hosting",
  });
  await guest(prefix + "pay", quote);
  await guest(prefix + "pay", quote);
  const charge = { merchant: "Railway", amount: 1000, requestId: randomUUID() };
  await owner(prefix + "purchase", charge);
  await owner(prefix + "purchase", charge);
  assert.equal((await view()).balance, 1500);
  assert.equal((await shared()).receipts.length, 2);
  assert.match(
    await (await fetch(base + "/badge/" + id + ".svg")).text(),
    /22d funded/,
  );
  const second = await fixture(t, { pool });
  assert.equal(
    (await second.guest("state?project=" + id)).projects.find(
      (p) => p.id === id,
    ).balance,
    1500,
  );
  for (let i = 0; i < 8; i++) await owner("projects", project);
  await owner("projects", project, 429);
});
test("public API rejects cross-origin writes and malformed bodies and marks cookies secure", async (t) => {
  const { base } = await fixture(t, { secure: true });
  const response = await fetch(base + "/api/state");
  assert.match(
    response.headers.get("set-cookie"),
    /HttpOnly; Secure; SameSite=Lax/,
  );
  assert.match(response.headers.get("cache-control"), /no-store/);
  const headers = {
    "content-type": "application/json",
    cookie: response.headers.get("set-cookie").split(";")[0],
  };
  const send = (body, extra) =>
    fetch(base + "/api/projects", {
      method: "POST",
      headers: { ...headers, ...extra },
      body,
    });
  assert.equal(
    (await send("{}", { origin: "https://wrong.example" })).status,
    403,
  );
  assert.equal((await send("{")).status, 400);
  assert.equal(
    (await send(JSON.stringify({ data: "x".repeat(11000) }))).status,
    413,
  );
  assert.equal((await fetch(base + "/badge/missing.svg")).status, 404);
});
test("isolated demo persists reloads and prevents duplicate payments and purchases", async () => {
  const { browserApi } = await import("./demo.js");
  let value;
  const storage = {
    getItem: () => value,
    setItem: (_, v) => {
      value = v;
    },
  };
  const api = (path, b) => browserApi(path, b, storage);
  assert.equal((await api("state")).projects.length, 9);
  const { id } = await api("projects", project);
  const op = (name, b) => api(`projects/${id}/${name}`, b);
  const quote = await op("quote", { amount: 2500, purpose: "Hosting" });
  assert.equal(quote.total, 3610);
  await op("pay", quote);
  await op("pay", quote);
  const expense = {
    merchant: "Railway",
    amount: 1000,
    requestId: randomUUID(),
  };
  await op("purchase", expense);
  await op("purchase", expense);
  await op("budget", { costs: [5000, 1000, 0, 0] });
  await op("save", { saved: true });
  const p = (await api("state")).projects[0];
  assert.equal(p.balance, 1500);
  assert.equal(p.days, 7);
  assert.equal(p.saved, true);
  assert.equal(p.receipts.length, 2);
  assert.equal(p.backers, 1);
  assert.equal(p.browser, true);
  await assert.rejects(async () =>
    op("purchase", { ...expense, amount: 2000, requestId: randomUUID() }),
  );
});
