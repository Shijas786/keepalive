import { createHash, randomUUID } from "node:crypto";
import { Problem, requireThat as check } from "./providers.js";

// Keep the bearer session cookie private, including from the issuer.
const userId = (req) =>
  createHash("sha256")
    .update("keepalive:user:" + req.user)
    .digest("hex");
const cents = (value) =>
  value == null ? null : Math.round(Number(value) * 100);
const text = (value) => (typeof value === "string" ? value : null);
function secureLink(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Problem("Invalid issuer link.", 502);
  }
  check(
    url.protocol === "https:" && !url.username && !url.password,
    "Invalid issuer link.",
    502,
  );
  return value;
}

export function personalCards({ one, run, exclusive, provider, clock }) {
  const lock = (owner, fn) => exclusive("personal:" + owner, fn);
  async function find(owner) {
    const row = await one(
      "SELECT card,state FROM personal_cards WHERE owner=?",
      owner,
    );
    return row && { id: row.card, ...JSON.parse(row.state) };
  }
  async function save(owner, { id, ...state }) {
    await run(
      `INSERT INTO personal_cards VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET state=excluded.state`,
      owner,
      id,
      JSON.stringify(state),
    );
  }
  function validateCard(c, owner, id) {
    check(
      c &&
        typeof c.id === "string" &&
        c.id &&
        (!id || c.id === id) &&
        (!c.client_ref || c.client_ref === owner) &&
        (!c.type || c.type === "standard"),
      "Vibed returned a different virtual card.",
      502,
    );
  }
  function complete(c, ok) {
    if (ok) c.loaded = true;
    c.lastLoad = ok ? "completed" : "failed";
    delete c.pending;
    c.loadKey = randomUUID();
  }
  async function summary(owner, c) {
    if (!c) return { card: null };
    const info = await provider.card(c.id);
    validateCard(info, owner, c.id);
    const status = c.status === "failed" ? "failed" : info.status || c.status;
    const frozen = !!info.frozen || status === "frozen";
    const active = status === "active" || frozen;
    const history = active
      ? await provider.transactions(c.id).catch(() => null)
      : null;
    const rows = Array.isArray(history?.data) ? history.data : [];
    const balance = cents(info.balance_usd);
    const before = JSON.stringify(c);
    c.status = status;
    if (!c.loaded && info.first_topup_min_usd != null)
      c.first = Math.max(1000, cents(info.first_topup_min_usd));
    if (status === "failed" && c.pending) complete(c, false);
    // An interrupted first request may have left no pending marker. Only a funded
    // standard card can switch on and expose its last four digits.
    if (
      !c.pending &&
      !c.loaded &&
      active &&
      !info.activation_pending &&
      info.last4 &&
      balance > 0 &&
      !info.balance_as_of
    )
      complete(c, true);
    // A balance increase alone could be a merchant refund. Only initial activation or a matching new load confirms a delayed webhook.
    if (c.pending) {
      const p = c.pending;
      const landed =
        !c.loaded &&
        !info.activation_pending &&
        info.last4 &&
        !info.balance_as_of &&
        balance >= p.amount;
      const credit =
        !history?.stale &&
        rows.some(
          (r) =>
            r.status === "success" &&
            cents(r.amount_usd) === p.amount &&
            Date.parse(r.date) >= p.time &&
            (r.type === "topup" ||
              /\b(top[ -]?up|card load)\b/i.test(r.description)) &&
            !/refund/i.test(r.description) &&
            r.type !== "refund",
        );
      if (landed || credit) complete(c, true);
    }
    c.switched = !!(
      c.loaded &&
      !info.activation_pending &&
      active &&
      info.last4
    );
    if (JSON.stringify(c) !== before) await save(owner, c);
    return {
      card: {
        status,
        frozen,
        loaded: c.loaded,
        minimum: c.loaded ? 900 : c.first,
        activationPending:
          !!info.activation_pending || !!(c.loaded && !c.switched && active),
        last4:
          !info.activation_pending && /^\d{4}$/.test(info.last4)
            ? String(info.last4)
            : null,
        balance: info.activation_pending ? null : balance,
        balanceAsOf: text(info.balance_as_of),
        pending: c.pending?.amount,
        loadKey: c.loadKey,
        lastLoad: c.lastLoad,
        codesVersion: c.codesVersion || 0,
        transactions: rows.map((r) => ({
          description: text(r.description),
          amount: cents(r.amount_usd),
          status: text(r.status),
          reason: text(r.decline_reason),
          date: text(r.date),
        })),
        stale: active && (!history || !!history.stale),
        asOf: text(history?.as_of),
      },
    };
  }
  async function read(req, res) {
    check(provider, "Vibed sandbox is not configured.", 503);
    const owner = userId(req);
    const result = await lock(owner, async () =>
      summary(owner, await find(owner)),
    );
    res.json(result);
  }
  async function sendLoad(owner, { id, loadKey }, amount) {
    let reply, failure;
    try {
      reply = await provider.topup(id, amount, "load-" + loadKey);
      check(
        (!reply.card_id || reply.card_id === id) &&
          (reply.amount_usd == null || cents(reply.amount_usd) === amount),
        "Check your card before retrying this top-up.",
        502,
      );
      check(
        reply.processing ||
          ["completed", "failed", "processing"].includes(reply.status),
        "Unexpected top-up response.",
        502,
      );
    } catch (error) {
      failure = error;
    }
    const result = await lock(owner, async () => {
      const c = await find(owner);
      if (c.loadKey !== loadKey) return { status: c.lastLoad };
      if (failure) {
        // An ambiguous network timeout may still be followed by a successful webhook.
        if (!(failure instanceof Problem)) return { status: "processing" };
        if (failure.status >= 500) throw failure;
        complete(c, false);
      } else if (reply.status === "completed" || reply.status === "failed") {
        complete(c, reply.status === "completed");
      }
      await save(owner, c);
      return { status: c.lastLoad, failure };
    });
    if (result.failure) throw result.failure;
    return result;
  }
  async function action(req, res) {
    check(provider, "Vibed sandbox is not configured.", 503);
    const owner = userId(req),
      { op } = req.params;
    const prepared = await lock(owner, async () => {
      const c = await find(owner);
      if (op === "issue") {
        if (c) return { status: c.status };
        const phone = text(req.body.phone)?.trim();
        check(
          /^\+[1-9]\d{7,14}$/.test(phone || ""),
          "Enter a mobile number with its country code.",
        );
        const created = await provider.issue(owner, phone);
        const issued = created.card || {
          ...created,
          id: created.card_id || created.id,
        };
        validateCard(issued, owner);
        const status = created.processing
          ? "processing"
          : issued.status || "active";
        await save(owner, {
          id: issued.id,
          status,
          loaded: false,
          first: Math.max(1000, cents(issued.first_topup_min_usd) || 1000),
          loadKey: randomUUID(),
        });
        return { status };
      }
      check(c, "Get your virtual card first.", 404);
      check(
        ["active", "frozen"].includes(c.status),
        "Your virtual card is not ready.",
        409,
      );
      if (op === "topup") {
        const { amount, loadKey } = req.body;
        check(!c.pending, "A top-up is already processing.", 409);
        check(
          loadKey === c.loadKey,
          "This top-up has already been submitted. Refresh your card.",
          409,
        );
        const minimum = c.loaded ? 900 : c.first;
        check(
          Number.isSafeInteger(amount) && amount >= minimum,
          `Minimum top-up is $${minimum / 100}.`,
        );
        const current = await provider.card(c.id);
        validateCard(current, owner, c.id);
        check(
          current.status === "active" && !current.frozen,
          "Your virtual card is not ready for a top-up.",
          409,
        );
        check(
          !c.loaded || (!current.activation_pending && c.switched),
          "Your virtual card is switching on.",
          409,
        );
        if (!c.loaded && current.first_topup_min_usd != null)
          check(
            amount >= cents(current.first_topup_min_usd),
            "Check your first top-up minimum and refresh your card.",
          );
        // Vibed can wait for our callback before returning the POST response.
        // Commit the reservation and release the owner's lock before dispatch.
        c.pending = { amount, time: clock() };
        c.lastLoad = "processing";
        await save(owner, c);
        return () => sendLoad(owner, c, amount);
      }
      if (op === "codes") {
        const data = await provider.codes(c.id);
        return {
          codes: (data.codes || []).map((r) => ({
            kind: text(r.kind),
            code: String(r.code),
            received: text(r.received_at),
          })),
        };
      }
      if (op === "freeze" || op === "unfreeze") {
        const result = await provider.freeze(
          c.id,
          op === "freeze",
          randomUUID(),
        );
        c.status = result.status || (op === "freeze" ? "frozen" : "active");
        await save(owner, c);
        return { status: c.status };
      }
      check(
        c.loaded && c.switched,
        "Your virtual card has not switched on yet.",
        409,
      );
      if (op === "details") {
        const info = await provider.card(c.id, true);
        validateCard(info, owner, c.id);
        if (info.details_url) return { url: secureLink(info.details_url) };
        check(
          info.number && info.cvv && typeof info.expiry === "string",
          "Card details are not available yet.",
          409,
        );
        return {
          number: info.number,
          cvv: info.cvv,
          expiry: info.expiry,
          name: text(info.name),
          address: text(info.billing_address),
        };
      }
      if (op === "wallet") {
        const result = await provider.wallet(c.id, randomUUID());
        if (result.status === "manual") return { manual: true };
        return { url: secureLink(result.wallet_link) };
      }
      throw new Problem("Unknown card action.", 404);
    });
    const result = typeof prepared === "function" ? await prepared() : prepared;
    res.status(result.status === "processing" ? 202 : 200).json(result);
  }

  async function event(e) {
    const kind = e.type;
    if (
      ![
        "card.issued",
        "card.failed",
        "card.transaction",
        "card.otp",
        "topup.completed",
        "topup.failed",
      ].includes(kind)
    )
      return false;
    const data = e.data || {};
    if (typeof data.card_id !== "string") return false;
    const row = await one(
      "SELECT owner FROM personal_cards WHERE card=?",
      data.card_id,
    );
    if (!row) return false;
    const { owner } = row;
    return lock(owner, async () => {
      if (await one("SELECT 1 FROM events WHERE id=?", e.id)) return true;
      const c = await find(owner);
      if (kind === "card.issued" && c.status === "processing")
        c.status = "active";
      if (kind === "card.failed") {
        c.status = "failed";
        if (c.pending) complete(c, false);
      }
      if (kind === "card.otp") c.codesVersion = (c.codesVersion || 0) + 1;
      c.revision = randomUUID();
      if (
        kind.startsWith("topup.") &&
        c.pending &&
        (data.amount_usd == null ||
          cents(data.amount_usd) === c.pending.amount) &&
        !(Date.parse(e.created_at) < c.pending.time - 1000)
      )
        complete(c, kind === "topup.completed");
      await save(owner, c);
      await run("INSERT INTO events VALUES(?) ON CONFLICT DO NOTHING", e.id);
      return true;
    });
  }
  return {
    read,
    action,
    event,
    revision: async (req) => (await find(userId(req)))?.revision,
  };
}
