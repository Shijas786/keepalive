import React, { useEffect, useState } from "react";
import { ArrowUpRight, Coins, Link2, Rocket } from "lucide-react";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumSignificantDigits: 6,
});
const cap = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 2,
});

function TokenStats({ id, mint, api }) {
  const [data, setData] = useState();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    async function refresh() {
      if (document.hidden) return;
      try {
        const result = await api(`projects/${id}/token`);
        if (!active || result.mint !== mint) return;
        setData(result);
        setFailed(false);
      } catch {
        if (active) setFailed(true);
      }
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [id, mint, api]);

  return (
    <>
      <div className="row token-name">
        {data?.symbol && <bdi>{data.symbol}</bdi>}
        <a
          href={`https://solscan.io/token/${mint}`}
          target="_blank"
          rel="noopener noreferrer"
          className="line"
          title={mint}
          aria-label={`View mint ${mint} on Solscan`}
        >
          {mint.slice(0, 6)}…{mint.slice(-5)} <ArrowUpRight size={14} />
        </a>
      </div>
      {data && (
        <dl className="token-stats">
          <div>
            <dt>Price</dt>
            <dd>{data.price == null ? "—" : usd.format(data.price)}</dd>
          </div>
          <div>
            <dt>Market cap</dt>
            <dd>{data.marketCap == null ? "—" : cap.format(data.marketCap)}</dd>
          </div>
          <div>
            <dt>Holders</dt>
            <dd>{data.holders?.toLocaleString("en-US") ?? "—"}</dd>
          </div>
        </dl>
      )}
      <p className="fine" role="status">
        {failed ? "Market data unavailable. Retrying automatically. " : ""}
        {data
          ? `${data.source} · ${failed ? "Last available" : "Checked"} ${new Date(data.checkedAt).toLocaleTimeString()}`
          : !failed && "Loading market data…"}
      </p>
      <p className="fine">
        Linked by the maintainer. Token value does not fund runway.
      </p>
    </>
  );
}

export function ProjectToken({ p, open, api }) {
  if (!p.verified || (!p.mine && !p.mint)) return null;
  return (
    <section className="panel project-token">
      <div className="spread">
        <h3 className="line">
          <Coins className="lime" size={19} /> Project token
        </h3>
        {p.mine && p.mint && (
          <button className="lime" onClick={() => open("token", p)}>
            Edit token
          </button>
        )}
      </div>
      {p.mint ? (
        <TokenStats key={p.mint} id={p.id} mint={p.mint} api={api} />
      ) : (
        <>
          <p>
            Link an existing Solana token or launch one on Vibed, then return
            with its mint address.
          </p>
          <div className="row wrap">
            <a
              className="btn line"
              href="https://vibed.cards/launchpad/new"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Rocket size={16} /> Launch on Vibed <ArrowUpRight size={15} />
            </a>
            <button className="btn" onClick={() => open("token", p)}>
              <Link2 size={16} /> Link token
            </button>
          </div>
          <p className="fine">
            Vibed opens in a new tab. Launches there use real funds, not sandbox
            credits.
          </p>
        </>
      )}
    </section>
  );
}

export function TokenForm({ p, act, busy, close }) {
  const [remove, setRemove] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const mint = remove ? null : e.currentTarget.elements.mint.value.trim();
        if (await act(p, "token", { mint })) close();
      }}
    >
      <h2>
        {remove
          ? "Unlink token?"
          : p.mint
            ? "Edit project token"
            : "Link project token"}
      </h2>
      {remove ? (
        <p>
          This removes the market panel from {p.name}. The token itself won’t
          change.
        </p>
      ) : (
        <>
          <p>
            The mint and its market data will be public on {p.name}. Linking
            doesn’t transfer funds or prove token ownership.
          </p>
          <label>
            Solana mint address
            <input
              name="mint"
              autoComplete="off"
              spellCheck={false}
              required
              disabled={busy}
              placeholder="Paste the token mint"
              defaultValue={p.mint || ""}
            />
          </label>
        </>
      )}
      <button disabled={busy} className="btn primary full">
        {busy
          ? "Saving…"
          : remove
            ? "Confirm unlink"
            : p.mint
              ? "Save token"
              : "Link token"}
      </button>
      {p.mint && (
        <button
          type="button"
          disabled={busy}
          className="btn full"
          onClick={() => setRemove(!remove)}
        >
          {remove ? "Cancel" : "Unlink token"}
        </button>
      )}
    </form>
  );
}
