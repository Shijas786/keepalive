import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createApp } from "./server.js";
import { tokenMarket } from "./market.js";
import { webhookEndpoint } from "./api/webhook.js";
import { vibed, repository, telegram, sandboxSettings } from "./providers.js";
import { calcFees, days, coverage, emergency, runwayDate } from "./shared.js";

test("runway forecasts use calendar days and exclude checkout fees from coverage", () => {
  const start = new Date(2026, 11, 31);
  assert.deepEqual(runwayDate(4, start), new Date(2027, 0, 4));
  assert.deepEqual(runwayDate(1, new Date(2028, 1, 28)), new Date(2028, 1, 29));
  assert.deepEqual(runwayDate(0, start), new Date(2026, 11, 31));
  assert.equal(runwayDate(100000001, start), null);
  assert.equal(coverage(1000, 3600), "8 days");
  assert.equal(coverage(500, 15000), "1 day");
  assert.equal(coverage(500, 20000), "less than a day");
  assert.equal(emergency({ days: days(699, 3000) }), true);
  assert.equal(emergency({ days: 7 }), false);
});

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
test("bad production settings keep the demo online without sending non-test keys", async (t) => {
  const invalid = sandboxSettings({
    VIBED_API_KEY: "not-a-test-key",
    VIBED_WEBHOOK_SECRET: "example",
  });
  const { owner } = await fixture(t, invalid);
  assert.equal((await owner("state")).sandbox, false);
  assert.deepEqual(await owner("health"), {
    status: "ok",
    storage: "sqlite",
    payments: "simulated",
    configuration: "test-key-required",
  });
  assert.equal(
    sandboxSettings({ VIBED_API_KEY: "vbd_test_example" }).configuration,
    "webhook-secret-required",
  );
  const { provider } = sandboxSettings({
    VIBED_API_KEY: ' "vbd_test_example" ',
    VIBED_WEBHOOK_SECRET: " example\n",
  });
  const body = Buffer.from("{}");
  assert.ok(
    provider.verify(
      body,
      createHmac("sha256", "example").update(body).digest("hex"),
    ),
  );
});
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
test("Vercel webhook authenticates the exact HTTP bytes before reading JSON", async (t) => {
  const provider = vibed({
    VIBED_API_KEY: "vbd_test_example",
    VIBED_WEBHOOK_SECRET: "fixture",
  });
  const app = createApp({ file: ":memory:", provider });
  t.after(() => app.locals.close());
  const endpoint = webhookEndpoint(() => app);
  const url = "https://example.org/api/webhook";
  const raw =
    '{\n "id": "test-1", "type": "test.ping", "data":{"label":"é"}\n}\n';
  const sign = (body) =>
    createHmac("sha256", "fixture").update(body).digest("hex");
  const send = (body, signature, type = "application/json") =>
    endpoint.fetch(
      new Request(url, {
        method: "POST",
        headers: {
          "content-type": type,
          ...(signature && { "X-Vibed-Signature": signature }),
        },
        body,
      }),
    );
  const signature = sign(raw);
  assert.equal((await send(raw, signature)).status, 204);
  assert.equal((await send(raw, signature, "text/plain")).status, 204);
  assert.equal(
    (await send(JSON.stringify(JSON.parse(raw)), signature)).status,
    401,
  );
  assert.equal((await send(raw)).status, 401);
  assert.equal((await send(raw, "0".repeat(64))).status, 401);
  assert.equal((await send("{", signature)).status, 401);
  assert.equal((await send("{", sign("{"))).status, 400);
  const live = JSON.stringify({
    id: "evt",
    type: "payment.completed",
    livemode: true,
  });
  assert.equal((await send(live, sign(live))).status, 400);
  assert.equal((await send("a".repeat(102401), signature)).status, 413);
  assert.equal((await endpoint.fetch(new Request(url))).status, 405);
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
  const ping = { ...paid, type: "test.ping", livemode: undefined };
  assert.equal(await webhook(ping, false), 401);
  assert.equal(await webhook(ping), 204);
  assert.equal(await webhook(ping), 204);
  assert.equal(await webhook({ ...ping, id: undefined }), 400);
  assert.equal(await webhook({ ...paid, livemode: undefined }), 400);
  assert.equal(await webhook({ ...paid, livemode: true }), 400);
  assert.equal((await view()).balance, 0);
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
  assert.equal(await webhook({ ...tx, livemode: undefined }), 400);
  assert.equal(await webhook({ ...tx, livemode: true }), 400);
  assert.equal((await view()).balance, 2000);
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
test("only verified maintainers can publish, replace or unlink a token", async (t) => {
  const mint = "So11111111111111111111111111111111111111112";
  const other = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  let searches = 0,
    now = 0;
  const market = tokenMarket({
    clock: () => now,
    key: "",
    send: async (url, options) => {
      searches++;
      assert.equal(options.headers, undefined);
      assert.equal(options.redirect, "error");
      const address = new URL(url).searchParams.get("query");
      return Response.json([
        {
          id: address === other ? other : mint,
          symbol: "TEST",
          mcap: 1200000,
          usdPrice: 0.0000025,
          holderCount: 3100,
          extra: "not public",
        },
      ]);
    },
  });
  const { owner, guest, view, prefix } = await fixture(t, {
    market,
    verifyRepo: async () => ({ verified: true }),
  });
  const path = prefix + "token";
  await owner(path, { mint }, 403);
  await owner(prefix + "verify", {});
  await guest(path, { mint }, 403);
  await guest(path, undefined, 404);
  for (const bad of [
    "",
    "  ",
    "0".repeat(44),
    "https://example.org/mint",
    1,
    {},
    undefined,
  ])
    await owner(path, { mint: bad }, 400);
  assert.equal(searches, 0);
  await owner(path, { mint: "  " + mint + " " });
  assert.equal((await view(guest)).mint, mint);
  assert.deepEqual(await guest(path), {
    mint,
    symbol: "TEST",
    price: 0.0000025,
    marketCap: 1200000,
    holders: 3100,
    source: "Jupiter",
    checkedAt: 0,
  });
  assert.equal(searches, 1);
  now = 60000;
  await Promise.all([owner(path), guest(path)]);
  assert.equal(searches, 2);
  await owner(path, { mint: "a".repeat(43) }, 422);
  assert.equal((await view()).mint, mint);
  await guest(path, { mint: null }, 403);
  await owner(path, { mint: other });
  assert.equal((await guest(path)).mint, other);
  assert.equal((await view()).balance, 0);
  assert.equal((await view()).days, 0);
  await owner(path, { mint: null });
  assert.equal((await view(guest)).mint, undefined);
  await guest(path, undefined, 404);
});

test("market lookups isolate Terminal keys, merge holder totals and reject unavailable data", async () => {
  const mint = "So11111111111111111111111111111111111111112";
  const lookup = (vibedResult, jupiterResult) =>
    tokenMarket({
      key: "pk_term_fixture",
      send: async (url, options) => {
        if (url === `https://vibed.cards/api/v1/terminal/tokens/${mint}`) {
          assert.deepEqual(options.headers, {
            "x-vibed-key": "pk_term_fixture",
          });
          return vibedResult;
        }
        assert.equal(url, `https://api.jup.ag/tokens/v2/search?query=${mint}`);
        assert.equal(options.headers, undefined);
        return jupiterResult;
      },
    })(mint);
  const failure = () => new Response("private error", { status: 429 });
  const jup = () =>
    Response.json([{ id: mint, holderCount: 234, usdPrice: 2.5, fdv: 9000 }]);
  const combined = await lookup(
    Response.json({ mint, price: 2, mcap: 0, holders: [{}] }),
    jup(),
  );
  assert.equal(combined.price, 2);
  assert.equal(combined.marketCap, 0);
  assert.equal(combined.holders, 234);
  assert.equal(combined.source, "Vibed + Jupiter");
  const partial = await lookup(
    Response.json({ mint, price: 0.001, mcap: -1 }),
    failure(),
  );
  assert.equal(partial.marketCap, null);
  assert.equal(partial.holders, null);
  const fallback = await lookup(failure(), jup());
  assert.equal(fallback.source, "Jupiter");
  assert.equal(fallback.price, 2.5);
  assert.equal(fallback.marketCap, null);
  await assert.rejects(lookup(failure(), failure()), {
    status: 503,
    message: "Market data unavailable. Try again shortly.",
  });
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
test("standard card: private issuance, webhook updates, top-ups and wallet handoff", async (t) => {
  const phone = "+14155550123",
    card = { id: "pp_private", status: "processing", type: "standard" };
  const posts = [],
    history = [];
  let manual = false,
    hosted = false;
  const provider = vibed(
    { VIBED_API_KEY: "vbd_test_fixture", VIBED_WEBHOOK_SECRET: "fixture" },
    async (url, opts) => {
      assert.equal(opts.headers.Authorization, "Bearer vbd_test_fixture");
      assert.equal(opts.redirect, "error");
      const path = url.slice("https://vibed.cards/api/v1/cards".length);
      const ok = (data, status = 200) =>
        Response.json({ ...data, livemode: false }, { status });
      if (opts.method === "POST") {
        const key = opts.headers["Idempotency-Key"];
        assert.ok(key);
        assert.ok(!posts.some((x) => x.key === key));
        const body = JSON.parse(opts.body);
        posts.push({ key, body, path });
        if (!path) {
          card.client_ref = body.client_ref;
          return ok(
            {
              card_id: card.id,
              first_topup_min_usd: 12,
              processing: true,
              balance_usd: 982,
            },
            202,
          );
        }
        if (path === "/pp_private/topup")
          return ok(
            {
              status: "processing",
              amount_usd: body.amount,
              card_id: card.id,
              balance_usd: 964,
            },
            202,
          );
        if (path === "/pp_private/wallet-code")
          return ok(
            manual
              ? { status: "manual" }
              : {
                  status: "link",
                  wallet_link: "https://example.invalid/" + posts.length,
                },
          );
        if (["/pp_private/freeze", "/pp_private/unfreeze"].includes(path)) {
          card.status = path.endsWith("/freeze") ? "frozen" : "active";
          return ok({ status: card.status });
        }
      } else {
        if (path === "/pp_private") return ok(card);
        if (path === "/pp_private/transactions") return ok({ data: history });
        if (path === "/pp_private/codes")
          return ok({ codes: [{ kind: "payment_3ds", code: "fixture-code" }] });
        if (path === "/pp_private?reveal=true")
          return ok({
            ...card,
            ...(hosted
              ? { details_url: "https://example.invalid/single-use" }
              : {
                  number: "fixture-number",
                  cvv: "fixture-cvv",
                  expiry: "12/30",
                }),
          });
      }
      throw Error("Unexpected provider call");
    },
  );
  const { base, owner, guest } = await fixture(t, { provider });
  const event = async (type, id, data = {}, valid = true) => {
    const body = JSON.stringify({
      type,
      id,
      livemode: false,
      created_at: new Date().toISOString(),
      data: { card_id: card.id, ...data },
    });
    const signature = createHmac("sha256", "fixture")
      .update(body)
      .digest("hex");
    const r = await fetch(base + "/api/webhook", {
      method: "POST",
      headers: { "X-Vibed-Signature": valid ? signature : "invalid" },
      body,
    });
    assert.equal(r.status, valid ? 204 : 401);
  };
  const view = async () => (await owner("card")).card;
  const revision = async () => (await owner("state?card=1")).cardRevision;
  assert.equal(await view(), null);
  await owner("card/issue", { phone: "bad" }, 400);
  const issue = () => owner("card/issue", { phone, client_ref: "forged" }, 202);
  await Promise.all([issue(), issue()]);
  assert.equal(posts.length, 1);
  assert.match(card.client_ref, /^[0-9a-f]{64}$/);
  assert.deepEqual(posts[0].body, {
    phone,
    type: "standard",
    client_ref: card.client_ref,
  });
  assert.equal((await view()).status, "processing");
  await owner("card/topup", {}, 409);
  await event("card.issued", "issued");
  card.status = "active";
  const first = await view();
  assert.equal(first.minimum, 1200);
  assert.equal(first.balance, null);
  const load = { amount: 1200, loadKey: first.loadKey };
  await owner("card/topup", { ...load, amount: 1199 }, 400);
  await owner("card/topup", load, 202);
  assert.deepEqual(posts.at(-1).body, { amount: 12 });
  await owner("card/topup", load, 409);
  assert.equal(posts.length, 2);
  card.activation_pending = true;
  await event("topup.completed", "load", {}, false);
  assert.equal((await view()).pending, 1200);
  await event("topup.completed", "load", { amount_usd: 12 });
  const switching = await view();
  assert.equal(switching.activationPending, true);
  assert.equal(switching.minimum, 900);
  assert.equal(switching.pending, undefined);
  await owner("card/wallet", {}, 409);
  await owner("card/details", {}, 409);
  Object.assign(card, {
    last4: "4242",
    balance_usd: 12,
    activation_pending: false,
  });
  history.push({
    description: "Private merchant",
    amount_usd: -2.25,
    status: "success",
  });
  const rev = await revision();
  await event("card.transaction", "txn");
  assert.notEqual(await revision(), rev);
  assert.equal((await guest("state?card=1")).cardRevision, undefined);
  const active = await view();
  assert.equal(active.transactions[0].amount, -225);
  assert.equal(active.last4, "4242");
  assert.equal(active.balance, 1200);
  assert.equal(active.activationPending, false);
  await owner("card/topup", load, 409);
  await owner("card/topup", { amount: 899, loadKey: active.loadKey }, 400);
  await owner("card/topup", { amount: 900, loadKey: active.loadKey }, 202);
  await event("topup.completed", "load", { amount_usd: 12 });
  card.balance_usd = 21;
  history.push({
    description: "Refund",
    amount_usd: 9,
    status: "success",
    date: new Date().toISOString(),
  });
  assert.equal((await view()).pending, 900);
  await event("topup.failed", "retry", { amount_usd: 9 });
  assert.equal((await view()).lastLoad, "failed");
  assert.equal((await guest("card")).card, null);
  for (const op of ["details", "wallet", "codes", "freeze", "topup"])
    await guest("card/" + op, { card_id: card.id }, 404);
  await event("card.otp", "otp", { code: "fixture-code" });
  await event("card.otp", "otp", { code: "fixture-code" });
  assert.equal((await view()).codesVersion, 1);
  assert.equal((await owner("card/codes", {})).codes[0].kind, "payment_3ds");
  assert.equal((await owner("card/details", {})).number, "fixture-number");
  hosted = true;
  assert.ok((await owner("card/details", {})).url);
  const wallet = () => owner("card/wallet", {});
  assert.notEqual((await wallet()).url, (await wallet()).url);
  manual = true;
  assert.deepEqual(await wallet(), { manual: true });
  await owner("card/freeze", {});
  assert.equal((await view()).frozen, true);
  await owner("card/unfreeze", {});
  assert.equal((await view()).frozen, false);
  assert.doesNotMatch(
    JSON.stringify([await view(), await owner("state"), await guest("state")]),
    /fixture-|example\.invalid|pp_private|14155550123/,
  );
  assert.doesNotMatch(
    JSON.stringify(await owner("state")),
    /Private merchant|4242/,
  );
  await event("card.failed", "cancelled");
  assert.equal((await view()).status, "failed");
  await owner("card/details", {}, 409);
});

test("personal card: successful first load without webhook, double-click and immediate subsequent top-up", async (t) => {
  const card = { id: "standard", status: "active" };
  let loads = 0;
  const provider = {
    issue: async () => ({ card }),
    card: async () => card,
    transactions: async () => ({ data: [] }),
    topup: async () => ({ status: ++loads === 1 ? "processing" : "completed" }),
  };
  const { owner } = await fixture(t, { provider });
  const view = async () => (await owner("card")).card;
  await owner("card/issue", { phone: "+14155550123" });
  const { loadKey, minimum } = await view();
  assert.equal(minimum, 1000);
  await owner("card/topup", { amount: 999, loadKey }, 400);
  await owner("card/topup", { amount: 1000, loadKey }, 202);
  Object.assign(card, { activation_pending: true, balance_usd: 10 });
  assert.equal((await view()).balance, null);
  Object.assign(card, { activation_pending: false, last4: "1234" });
  const second = await view();
  assert.equal(second.loaded, true);
  assert.equal(second.minimum, 900);
  const again = { amount: 900, loadKey: second.loadKey };
  await owner("card/topup", again);
  await owner("card/topup", again, 409);
  assert.equal(loads, 2);
});

test("Vibed sandbox failures: sanitized API balance, switching, busy and non-test responses", async (t) => {
  let status, code;
  const provider = vibed(
    { VIBED_API_KEY: "vbd_test_fixture", VIBED_WEBHOOK_SECRET: "fixture" },
    async () =>
      Response.json(
        { livemode: true, error: { code, message: "private" } },
        { status, headers: { "Retry-After": "46" } },
      ),
  );
  const { owner } = await fixture(t, { provider });
  const issue = (expected) =>
    owner("card/issue", { phone: "+14155550123" }, expected);
  status = 402;
  assert.match((await issue(402)).error, /top up the Vibed API balance/);
  status = 409;
  code = "CARD_NOT_ACTIVE";
  assert.match((await issue(409)).error, /not switched on/);
  status = 503;
  await assert.rejects(
    provider.card("fixture"),
    (e) => e.retryAfter === 46 && !e.message.includes("private"),
  );
  status = 201;
  await issue(502);
});

test("issuer can await signed callbacks before returning payment, charge and top-up responses", async (t) => {
  let paid = false,
    history = [],
    loads = 0,
    purchases = 0;
  const card = { id: "early", status: "active", activation_pending: true };
  const provider = {
    verify: vibed({
      VIBED_API_KEY: "vbd_test_fixture",
      VIBED_WEBHOOK_SECRET: "fixture",
    }).verify,
    issue: async () => ({ card }),
    card: async () => card,
    transactions: async () => ({ data: [] }),
    topup: async () => {
      loads++;
      await notify("topup.completed", { card_id: card.id, amount_usd: 10 });
      return { status: "processing" };
    },
    quote: async () => ({
      id: "sandbox-payment",
      pay_network: "solana",
      pay_currency: "USDC",
      pay_amount: 36.1,
    }),
    status: async () => ({
      id: "sandbox-payment",
      card_id: "online",
      status: paid ? "completed" : "waiting",
      amount_usd: 25,
    }),
    pay: async () => {
      paid = true;
      await notify("payment.completed", { payment: { id: "sandbox-payment" } });
    },
    history: async () => history,
    buy: async () => {
      purchases++;
      history = [
        {
          id: "debit",
          description: "Railway",
          status: "success",
          amount_usd: -10,
        },
      ];
      await notify("card.transaction", { card_id: "online" });
    },
  };
  const { base, owner, prefix, view } = await fixture(t, { provider });
  async function notify(type, data) {
    const body = JSON.stringify({
      id: randomUUID(),
      livemode: false,
      type,
      data,
      created_at: new Date().toISOString(),
    });
    const res = await fetch(base + "/api/webhook", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(1500),
      headers: {
        "X-Vibed-Signature": createHmac("sha256", "fixture")
          .update(body)
          .digest("hex"),
      },
    });
    assert.equal(res.status, 204);
  }
  await owner("card/issue", { phone: "+14155550123" });
  const load = { amount: 1000, loadKey: (await owner("card")).card.loadKey };
  const result = await owner("card/topup", load);
  assert.equal(result.status, "completed");
  await owner("card/topup", load, 409);
  assert.equal(loads, 1);
  assert.equal((await owner("card")).card.loaded, true);
  const quote = await owner(prefix + "quote", {
    amount: 2500,
    purpose: "Hosting",
  });
  assert.equal((await owner(prefix + "pay", quote)).status, "completed");
  const purchase = {
    merchant: "Railway",
    amount: 1000,
    requestId: randomUUID(),
  };
  await owner(prefix + "purchase", purchase);
  await owner(prefix + "purchase", purchase);
  assert.equal(purchases, 1);
  assert.equal((await view()).balance, 1500);
  assert.equal((await view()).receipts.length, 2);
});

test("recover a funded card after an interrupted first load and preserve a timed-out pending load", async (t) => {
  const card = { id: "recovered", status: "active", activation_pending: true };
  const provider = {
    issue: async () => ({ card }),
    card: async () => card,
    transactions: async () => ({ data: [] }),
    topup: async () => {
      throw new DOMException("timeout", "TimeoutError");
    },
  };
  const { owner } = await fixture(t, { provider });
  const view = async () => (await owner("card")).card;
  await owner("card/issue", { phone: "+14155550123" });
  const first = await view();
  Object.assign(card, {
    activation_pending: false,
    last4: "1234",
    balance_usd: 10,
  });
  const active = await view();
  assert.equal(active.loaded, true);
  assert.equal(active.minimum, 900);
  await owner("card/topup", { amount: 1000, loadKey: first.loadKey }, 409);
  const next = { amount: 900, loadKey: active.loadKey };
  await owner("card/topup", next, 202);
  assert.equal((await view()).pending, 900);
  await owner("card/topup", next, 409);
});
