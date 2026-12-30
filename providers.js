import { createHmac, timingSafeEqual } from "node:crypto";
export class Problem extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export function requireThat(ok, message, status) {
  if (!ok) throw new Problem(message, status);
}
export function vibed(env = process.env, send = fetch) {
  const key = env.VIBED_API_KEY;
  if (!key) return null;
  if (!key.startsWith("vbd_test_") || !env.VIBED_WEBHOOK_SECRET)
    throw Error(
      "Use a Vibed sandbox key and webhook secret. Live mode is disabled.",
    );
  async function call(path, body, id) {
    const response = await send("https://vibed.cards/api/v1" + path, {
      method: body ? "POST" : "GET",
      signal: AbortSignal.timeout(6500),
      redirect: "error",
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body
          ? { "Content-Type": "application/json", "Idempotency-Key": id }
          : {}),
      },
      body: body && JSON.stringify(body),
    });
    requireThat(
      response.ok,
      "Vibed sandbox unavailable. Check the test balance or retry shortly.",
      502,
    );
    const data = await response.json();
    requireThat(data.livemode === false, "Expected sandbox data.", 502);
    return data;
  }
  return {
    verify(body, signature) {
      return (
        Buffer.isBuffer(body) &&
        /^[a-f0-9]{64}$/i.test(signature || "") &&
        timingSafeEqual(
          createHmac("sha256", env.VIBED_WEBHOOK_SECRET).update(body).digest(),
          Buffer.from(signature, "hex"),
        )
      );
    },
    quote: (project, order) =>
      call(
        "/payments",
        {
          type: project.card ? "topup" : "card",
          ...(project.card
            ? { card_id: project.card }
            : { card_type: "online" }),
          amount_usd: order.amount / 100,
          client_ref: order.id,
        },
        order.id,
      ),
    pay: (order) =>
      call(
        `/sandbox/payments/${encodeURIComponent(order.provider)}/pay`,
        {},
        order.id + "-pay",
      ),
    status: (order) => call(`/payments/${encodeURIComponent(order.provider)}`),
    buy: (card, merchant, cents, id) =>
      call(
        `/sandbox/cards/${encodeURIComponent(card)}/transactions`,
        { merchant, amount_usd: cents / 100, outcome: "approved" },
        id,
      ),
    async history(card) {
      const entries = await call(
        `/cards/${encodeURIComponent(card)}/transactions`,
      );
      requireThat(
        !entries.stale && Array.isArray(entries.data),
        "Transaction history is stale. Refresh before reconciling.",
        503,
      );
      return entries.data;
    },
  };
}

export async function repository(project, send = fetch) {
  const options = { redirect: "error", signal: AbortSignal.timeout(7000) };
  const base = `https://api.github.com/repos/${project.repo}`;
  const response = await send(base, options);
  requireThat(
    response.ok,
    "Public GitHub repository not found or rate limited.",
    422,
  );
  const meta = await response.json();
  requireThat(
    meta.full_name?.toLowerCase() === project.repo.toLowerCase(),
    "Repository path changed.",
    422,
  );
  if (!project.verified) {
    const proof = await send(`${base}/readme`, {
      ...options,
      headers: { Accept: "application/vnd.github.raw+json" },
    });
    requireThat(
      proof.ok && (await proof.text()).includes(project.proof),
      "Verification marker not found in the default branch README.",
      422,
    );
  }
  let pages = "No Pages site";
  if (meta.has_pages) {
    const [owner, repo] = project.repo.split("/");
    const url =
      `https://${owner}.github.io/` +
      (repo.toLowerCase() === owner.toLowerCase() + ".github.io"
        ? ""
        : repo + "/");
    try {
      const res = await send(url, {
        method: "HEAD",
        signal: AbortSignal.timeout(4500),
        redirect: "manual",
      });
      pages = res.ok ? "Reachable" : `HTTP ${res.status}`;
    } catch {
      pages = "Unavailable";
    }
  }
  return {
    verified: true,
    checkedAt: Date.now(),
    pushedAt: meta.pushed_at,
    pages,
  };
}

export async function telegram(project, env = process.env, send = fetch) {
  if (
    !env.TELEGRAM_BOT_TOKEN ||
    !env.TELEGRAM_CHAT_ID ||
    env.TELEGRAM_PROJECT !== project.id
  )
    return false;
  const response = await send(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text: `KeepAlive test alert: ${project.name} has ${project.days} estimated days left.`,
      }),
    },
  );
  requireThat(response.ok, "Telegram delivery failed.", 502);
  return true;
}
