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
