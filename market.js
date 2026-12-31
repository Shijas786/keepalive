import { Problem, requireThat as check } from "./providers.js";

const amount = (value) => (Number.isFinite(value) && value >= 0 ? value : null);

export function tokenMarket({
  key = process.env.VIBED_TERMINAL_KEY?.trim(),
  send = fetch,
  clock = Date.now,
} = {}) {
  const cache = new Map();

  async function request(url, headers) {
    const response = await send(url, {
      headers,
      signal: AbortSignal.timeout(5000),
      redirect: "error",
    });
    if (response.status === 404) return null;
    if (!response.ok) throw Error("Market unavailable");
    return response.json();
  }

  async function lookup(mint) {
    const [terminal, search] = await Promise.allSettled([
      /^pk_term_\S+$/.test(key || "")
        ? request(`https://vibed.cards/api/v1/terminal/tokens/${mint}`, {
            "x-vibed-key": key,
          })
        : null,
      // Vibed's top-holder list does not measure the total holder count.
      request(`https://api.jup.ag/tokens/v2/search?query=${mint}`),
    ]);
    const vibed = terminal.value?.mint === mint ? terminal.value : null;
    const jupiter = Array.isArray(search.value)
      ? search.value.find((item) => item?.id === mint)
      : null;
    if (!vibed && !jupiter) {
      if (terminal.status === "rejected" || !Array.isArray(search.value))
        throw new Problem("Market data unavailable. Try again shortly.", 503);
      throw new Problem(
        "Token not found. Check the mint or wait for a new launch to be indexed.",
        422,
      );
    }
    const symbol = vibed?.symbol || jupiter?.symbol;
    const count = amount(vibed?.holders) ?? amount(jupiter?.holderCount);
    return {
      mint,
      symbol: typeof symbol === "string" ? symbol.trim().slice(0, 20) : "",
      price: amount(vibed?.price) ?? amount(jupiter?.usdPrice),
      marketCap: amount(vibed?.mcap) ?? amount(jupiter?.mcap),
      holders: Number.isSafeInteger(count) ? count : null,
      source: vibed ? (jupiter ? "Vibed + Jupiter" : "Vibed") : "Jupiter",
      checkedAt: clock(),
    };
  }

  return async (mint) => {
    check(
      typeof mint === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint),
      "Enter a Solana token mint address.",
    );
    const prior = cache.get(mint);
    if (prior && prior.until > clock()) return prior.result;
    if (cache.size >= 250) cache.delete(cache.keys().next().value);
    const result = lookup(mint);
    cache.set(mint, { until: clock() + 30000, result });
    try {
      return await result;
    } catch (error) {
      if (cache.get(mint)?.result === result) cache.delete(mint);
      throw error;
    }
  };
}
