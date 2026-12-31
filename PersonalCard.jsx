import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Coins,
  QrCode,
  ReceiptText,
  Smartphone,
  ArrowRight,
  ArrowDownLeft,
  ArrowUpRight,
  Eye,
  Lock,
  LockOpen,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { money } from "./shared.js";
import VirtualCard from "./VirtualCard.jsx";
import "./personal.css";

const when = (value) => (value ? new Date(value).toLocaleString() : "");
const privateTitle = {
  details: "Virtual card details",
  codes: "Verification codes",
  wallet: "Apple Pay / Google Pay",
};

function PrivateView({ kind, data }) {
  if (kind === "codes")
    return (
      <>
        <p>Codes from the last 30 minutes. Never share them.</p>
        {!data.codes.length && <p>No recent codes.</p>}
        {data.codes.map((item, i) => (
          <div className="spread item" key={i}>
            <span>
              {item.kind === "payment_3ds" ? "3-D Secure" : item.kind}
              <small>{when(item.received)}</small>
            </span>
            <b>{item.code}</b>
          </div>
        ))}
      </>
    );
  if (data.manual)
    return (
      <p>
        Open your phone’s wallet, choose to add a card manually, then use Show
        card details to enter the number, expiry and CVV.
      </p>
    );
  if (data.url) {
    const wallet = kind === "wallet";
    return (
      <>
        <p>
          {wallet ? (
            <>
              <span className="mobile-wallet">
                Tap Open to continue in your phone’s wallet.
              </span>
              <span className="desktop-wallet">
                Scan this private QR code with your phone. Select Add to wallet
                again for a fresh code.
              </span>
            </>
          ) : (
            "Open the issuer’s single-use page to view your details."
          )}
        </p>
        {wallet && (
          <div className="wallet-qr">
            <QRCodeSVG
              value={data.url}
              size={212}
              marginSize={4}
              title="Scan with your phone to add this card"
            />
          </div>
        )}
        <a
          className={
            "btn primary full private-open" + (wallet ? " phone-open" : "")
          }
          href={data.url}
          target="_blank"
          referrerPolicy="no-referrer"
          rel="noopener noreferrer"
        >
          Open
        </a>
      </>
    );
  }
  return (
    <dl className="private-fields">
      {[
        ["Card number", data.number],
        ["Expiry", data.expiry],
        ["CVV", data.cvv],
        ["Cardholder", data.name],
        ["Billing address", data.address],
      ].map(([label, value]) =>
        value ? (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

function Steps({ step }) {
  return (
    <ol className="setup-steps" aria-label="Card setup">
      {["Issue", "Top up", "Activate"].map((label, i) => (
        <li
          key={label}
          aria-current={step === i ? "step" : undefined}
          className={step > i ? "complete" : ""}
        >
          <span>{step > i ? <Check size={14} /> : i + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  );
}

function Issue({ busy, act }) {
  const [phone, setPhone] = useState("");
  const testNumber = "+14155550123";
  return (
    <form
      className="issue-form"
      onSubmit={(e) => {
        e.preventDefault();
        act("issue", { phone });
      }}
    >
      <h2>Get your card</h2>
      <p>
        Try a personal virtual card with test funds. Your projects and
        sponsorships stay separate.
      </p>
      <div className="spread phone-label">
        <label htmlFor="test-phone">Mobile number</label>
        <button
          type="button"
          disabled={busy}
          onClick={() => setPhone(testNumber)}
        >
          Use test number
        </button>
      </div>
      <div className="amount-field">
        <Smartphone size={19} />
        <input
          id="test-phone"
          type="tel"
          name="phone"
          autoComplete="off"
          disabled={busy}
          required
          placeholder={testNumber}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          pattern="\+[1-9][0-9]{7,14}"
          title="Start with + and include your country code."
        />
      </div>
      <p className="fine">
        Use a fictional number with country code. Vibed receives it to issue
        your sandbox card.
      </p>
      <button className="btn primary full" disabled={busy}>
        {busy ? "Issuing…" : "Get your card"}
        <ArrowRight size={17} />
      </button>
      <p className="fine line">
        <Lock size={14} />
        Access stays in this browser. Clearing cookies removes it.
      </p>
    </form>
  );
}

function LoadFunds({ card, busy, act }) {
  const min = card.minimum / 100;
  const [value, setValue] = useState(String(min));
  const picks = [
    min,
    ...[10, 25, 50, 100, 250, 500].filter((n) => n > min),
  ].slice(0, 4);
  const cents = Math.round(Number(value) * 100);
  const below = value !== "" && cents < card.minimum;
  const preview =
    card.loaded && card.balance != null && !card.balanceAsOf && !card.frozen;
  return (
    <form
      className="load-funds"
      onSubmit={(e) => {
        e.preventDefault();
        act("topup", { amount: cents, loadKey: card.loadKey });
      }}
    >
      <div className="spread">
        <h2>{card.loaded ? "Top up" : "First top-up"}</h2>
        <small>Min. {money(card.minimum)}</small>
      </div>
      {!card.loaded && (
        <p>
          Add at least {money(card.minimum)} to switch on your virtual card.
        </p>
      )}
      {card.lastLoad === "failed" && (
        <div className="alert">
          Your previous top-up failed. No funds were added.
        </div>
      )}
      <label className="amount-field">
        <span>$</span>
        <input
          name="amount"
          type="number"
          inputMode="decimal"
          aria-label="Amount (USD)"
          min={min}
          step=".01"
          required
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={busy || card.frozen}
        />
        <small>USD</small>
      </label>
      <div className="amount-picks">
        {picks.map((n) => (
          <button
            key={n}
            className="btn"
            type="button"
            disabled={busy || card.frozen}
            aria-pressed={Number(value) === n}
            onClick={() => setValue(String(n))}
          >
            {money(Math.round(n * 100))}
          </button>
        ))}
      </div>
      {below && (
        <p className="minimum-error" role="alert">
          Enter at least {money(card.minimum)}.
        </p>
      )}
      {preview && !below && (
        <div className="spread balance-preview">
          <span>Estimated balance after top-up</span>
          <strong>
            {value && Number.isSafeInteger(cents)
              ? money(card.balance + cents)
              : "—"}
          </strong>
        </div>
      )}
      <button
        className="btn primary full"
        disabled={busy || card.frozen || below || !value}
      >
        {card.frozen ? "Unfreeze to top up" : busy ? "Working…" : "Top up"}{" "}
        <ArrowRight size={17} />
      </button>
      <p className="fine line">
        <Coins size={15} />
        Paid from the operator’s Vibed sandbox balance.
      </p>
    </form>
  );
}

function Transactions({ card }) {
  const [expanded, setExpanded] = useState(false);
  const { transactions } = card;
  const visible = expanded ? transactions : transactions.slice(0, 4);
  const seen = new Map();
  return (
    <section className="panel feed card-feed">
      <div className="spread">
        <h2>Transactions</h2>
        {transactions.length > 4 && (
          <button
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Show less" : "View all"}
          </button>
        )}
      </div>
      {card.stale && (
        <p className="fine">
          History delayed.{" "}
          {card.asOf ? "Last synced " + when(card.asOf) : "Refresh shortly."}
        </p>
      )}
      {!transactions.length && (
        <div className="no-tx">
          <ReceiptText size={23} />
          <span>Top-ups and purchases will appear here.</span>
        </div>
      )}
      {visible.map((item) => {
        const key = JSON.stringify(item);
        const count = (seen.get(key) || 0) + 1;
        seen.set(key, count);
        return (
          <div className="spread item" key={key + count}>
            <span className="row">
              <span
                className={"receipt-icon " + (item.amount > 0 ? "fund" : "")}
              >
                {item.amount > 0 ? (
                  <ArrowDownLeft size={18} />
                ) : (
                  <ArrowUpRight size={18} />
                )}
              </span>
              <span>
                {item.description || "Virtual card transaction"}
                <small>
                  {when(item.date)} · {item.status} {item.reason}
                </small>
              </span>
            </span>
            <b className={item.amount > 0 ? "lime" : ""}>
              {item.amount > 0 ? "+" : "−"}
              {money(Math.abs(item.amount))}
            </b>
          </div>
        );
      })}
    </section>
  );
}

function WalletPanel({ ready, busy, frozen, open }) {
  return (
    <section className="panel wallet-panel">
      <div className="row">
        <span className="wallet-mark">
          <Wallet size={22} />
        </span>
        <div>
          <h2>Apple Pay / Google Pay</h2>
          <small>
            {frozen
              ? "Unfreeze your card to continue."
              : !ready
                ? "Available after activation."
                : "Test wallet setup. No real payments."}
          </small>
        </div>
      </div>
      <button
        className="btn full"
        disabled={busy || !ready || frozen}
        onClick={open}
      >
        <QrCode className="desktop-wallet" size={17} />
        <Smartphone className="mobile-wallet" size={17} />
        Add to wallet <ArrowUpRight size={16} />
      </button>
    </section>
  );
}
export default function PersonalCard({
  api,
  sandbox,
  revision,
  Modal,
  Scene,
  Logo,
}) {
  const [card, setCard] = useState(),
    [refreshing, setRefreshing] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [panel, setPanel] = useState(null);
  const version = useRef(0),
    secret = useRef(0),
    working = useRef(false),
    retry = useRef(0);
  function hide() {
    ++secret.current;
    setPanel(null);
  }
  async function refresh() {
    if (!sandbox) return;
    const generation = ++version.current;
    setRefreshing(true);
    try {
      const result = await api("card");
      if (generation !== version.current) return;
      setCard(result.card);
      setError((old) => (old === "Loading your card details…" ? "" : old));
      if (!result.card) hide();
    } catch (e) {
      if (generation !== version.current) return;
      if (e.status === 503 && e.retryAfter) {
        setError("Loading your card details…");
        clearTimeout(retry.current);
        retry.current = setTimeout(refresh, e.retryAfter * 1000);
      } else setError(e.message);
    } finally {
      if (generation === version.current) setRefreshing(false);
    }
  }
  useEffect(() => {
    if (!sandbox) return;
    const tick = setInterval(() => {
      if (!document.hidden && !working.current) refresh();
    }, 30000);
    const visibility = () => {
      if (document.hidden) hide();
      else if (!working.current) refresh();
    };
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearInterval(tick);
      clearTimeout(retry.current);
      ++version.current;
      ++secret.current;
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [sandbox]);
  useEffect(() => {
    refresh();
  }, [sandbox, revision]);
  useEffect(() => {
    if (!panel) return;
    const timer = setTimeout(hide, 60000);
    return () => clearTimeout(timer);
  }, [panel?.kind]);
  useEffect(() => {
    if (panel?.kind !== "codes") return;
    let alive = true;
    const load = () =>
      api("card/codes", {})
        .then((data) => {
          if (alive) setPanel({ kind: "codes", data });
        })
        .catch((e) => {
          if (alive) {
            hide();
            setError(e.message);
          }
        });
    if (panel.revision !== card?.codesVersion) load();
    const timer = setInterval(load, 15000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [panel?.kind, card?.codesVersion]);

  async function act(op, body = {}) {
    if (working.current) return;
    working.current = true;
    const generation = ++secret.current;
    ++version.current;
    setRefreshing(false);
    setBusy(true);
    setError("");
    try {
      const data = await api("card/" + op, body);
      if (privateTitle[op]) {
        if (generation === secret.current && !document.hidden)
          setPanel({ kind: op, data, revision: card?.codesVersion });
      } else await refresh();
    } catch (e) {
      setError(e.message);
      if (op === "topup" || e.status === 409) await refresh();
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  const failed = card?.status === "failed",
    issuing = card && !["active", "frozen", "failed"].includes(card.status);
  const ready = card?.loaded && !failed && !issuing && !card.activationPending;
  const switching = card?.activationPending && (card.loaded || card.pending);
  const state = !card
    ? "Preview"
    : failed
      ? "Failed"
      : issuing
        ? "Issuing…"
        : card.activationPending
          ? "Switching on…"
          : card.frozen
            ? "Frozen"
            : card.pending
              ? "Top-up processing"
              : !card.loaded
                ? "First load needed"
                : "Active";
  const setup = sandbox && card !== undefined && !ready && !failed;
  const phase = !card || issuing ? 0 : switching || card.loaded ? 2 : 1;
  const waiting = issuing || switching || card?.pending;
  return (
    <div className="personal">
      <div className="spread card-heading">
        <div>
          <h1>My virtual card</h1>
          <p className="intro">
            {sandbox ? "Vibed sandbox" : "Preview"} · Test funds only
          </p>
        </div>
        {sandbox && (
          <button
            className="btn"
            disabled={busy || refreshing}
            onClick={() => {
              setError("");
              refresh();
            }}
          >
            <RefreshCw className={refreshing ? "turning" : ""} size={15} />{" "}
            Refresh
          </button>
        )}
      </div>
      {error && (
        <div role="alert" className="alert">
          {error}
        </div>
      )}
      <div className={"personal-grid" + (card === null ? " onboarding" : "")}>
        <div className="card-main">
          <VirtualCard Scene={Scene} Logo={Logo} card={card} state={state} />
          {card?.balanceAsOf && (
            <small>Last known balance · {when(card.balanceAsOf)}</small>
          )}
          {card && !failed && !issuing && (
            <div className="card-actions">
              <button
                className="btn"
                aria-label="Show card details"
                disabled={!ready || busy}
                onClick={() => act("details")}
              >
                <Eye size={19} />
                <span>
                  <span className="wide-action">Show card </span>details
                </span>
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => act(card.frozen ? "unfreeze" : "freeze")}
              >
                {card.frozen ? <LockOpen size={18} /> : <Lock size={18} />}
                {card.frozen ? "Unfreeze" : "Freeze"}
              </button>
              <button
                className="btn"
                aria-label="Verification codes"
                disabled={busy}
                onClick={() => act("codes")}
              >
                <ShieldCheck size={19} />
                <span>
                  <span className="wide-action">Verification </span>codes
                </span>
              </button>
            </div>
          )}
        </div>
        <section className="panel fund-panel">
          {setup && <Steps step={phase} />}
          {!sandbox ? (
            <>
              <h2>Sandbox unavailable</h2>
              <p>
                Personal virtual cards require the Vibed sandbox on the server.
              </p>
            </>
          ) : card === undefined ? (
            <p role="status">Loading your card details…</p>
          ) : !card ? (
            <Issue busy={busy} act={act} />
          ) : failed ? (
            <>
              <h2>Card unavailable</h2>
              <p>
                Vibed could not activate this card. Check with the operator
                about the refund.
              </p>
            </>
          ) : waiting ? (
            <div role="status" className="pending-load">
              <RefreshCw className="turning" size={24} />
              <h2>
                {issuing
                  ? "Issuing your card…"
                  : switching
                    ? "Switching on…"
                    : "Top-up processing"}
              </h2>
              <p>
                {issuing
                  ? "Waiting for Vibed to confirm your card."
                  : card.pending
                    ? `${money(card.pending)} is processing. Don’t submit it again.`
                    : "Activation usually takes a few minutes."}
              </p>
              <small>Checking automatically every 30 seconds.</small>
            </div>
          ) : (
            <LoadFunds key={card.loadKey} {...{ card, busy, act }} />
          )}
        </section>
        {sandbox && !failed && card !== undefined && (
          <WalletPanel
            ready={ready}
            busy={busy}
            frozen={card?.frozen}
            open={() => act("wallet")}
          />
        )}
        {card && <Transactions card={card} />}
      </div>
      {panel && (
        <Modal close={hide} busy={false} label={privateTitle[panel.kind]}>
          <h2>{privateTitle[panel.kind]}</h2>
          <PrivateView {...panel} />
          <p className="fine">
            Private · Hides in 60 seconds or when you leave this tab.
          </p>
          <button className="btn full" onClick={hide}>
            Done
          </button>
        </Modal>
      )}
    </div>
  );
}
