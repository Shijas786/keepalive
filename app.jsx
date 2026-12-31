import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  Check,
  Plus,
  Search,
  Heart,
  Activity,
  Bookmark,
  ChevronDown,
  Clipboard,
  Users,
  Settings2,
  ReceiptText,
  X,
  Flame,
  Layers3,
  Box,
  Orbit,
  Terminal,
  Database,
  ScanText,
  Asterisk,
  Triangle,
  Coins,
  CircleHelp,
  CirclePlay,
  CalendarDays,
  Compass,
  CreditCard,
  BadgeCheck,
  Timer,
  Wallet,
} from "lucide-react";
const Island = React.lazy(() => import("./Island.jsx"));
const PersonalCard = React.lazy(() => import("./PersonalCard.jsx"));
function Scene({ level }) {
  return (
    <React.Suspense fallback={null}>
      <Island level={level} />
    </React.Suspense>
  );
}
import {
  kinds,
  categories,
  money,
  days,
  calcFees,
  emergency,
  coverage,
  runwayDate,
} from "./shared.js";
import { guidedDemo, browserApi as simulate } from "./demo.js";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./style.css";

const spend = (n) => Math.round(Number(n) * 100);
const total = (costs) => costs.reduce((n, c) => n + c, 0);
const nav = [
  ["/", "Explore", Compass],
  ["/my-projects", "My projects", Layers3],
  ["/activity", "Activity", Activity],
  ["/card", "My card", CreditCard],
];
const date = (t) =>
  new Date(t).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const emblem = [
  Layers3,
  Asterisk,
  Box,
  Activity,
  Database,
  Triangle,
  Orbit,
  ScanText,
  Terminal,
];
let browserApi;
async function api(path, body) {
  if (browserApi) return browserApi(path, body);
  const project = location.pathname.match(/^\/project\/([\w-]+)$/)?.[1];
  const query =
    path !== "state"
      ? ""
      : project
        ? "?project=" + project
        : location.pathname === "/card"
          ? "?card=1"
          : "";
  let data, r;
  try {
    r = await fetch("/api/" + path + query, {
      signal: AbortSignal.timeout(30000),
      ...(body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    data = await r.json();
  } catch {
    throw Error("Could not reach KeepAlive. Check your connection and retry.");
  }
  if (!r.ok) {
    const error = Error(data.error || "Could not complete this request.");
    error.status = r.status;
    error.retryAfter = Number(r.headers.get("retry-after"));
    throw error;
  }
  if (path === "state" && data.browser) {
    browserApi = simulate;
    return browserApi(path);
  }
  return data;
}
function Logo() {
  return (
    <svg
      aria-hidden="true"
      width="32"
      height="30"
      viewBox="0 0 32 30"
      fill="currentColor"
    >
      <path
        d="M4 4h8v4h8V4h8v4h4v12h-4v4h-4v4h-4v2h-8v-2H8v-4H4v-4H0V8h4z"
        transform="translate(0 -2)"
      />
      <path
        stroke="#11170f"
        strokeWidth="2.5"
        fill="none"
        d="M0 14h9l3-5 5 11 3-6h12"
      />
    </svg>
  );
}
function Git() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="currentColor"
      aria-label="GitHub"
    >
      <path d="M12 1C5.9 1 1 5.9 1 12c0 4.9 3.2 9.1 7.5 10.5.55.1.75-.23.75-.52v-2.05c-3 .65-3.65-1.3-3.65-1.3-.5-1.27-1.24-1.62-1.24-1.62-1-.68.08-.66.08-.66 1.1.08 1.68 1.13 1.68 1.13.98 1.68 2.57 1.19 3.2.9.1-.7.39-1.2.7-1.47-2.43-.28-4.98-1.22-4.98-5.43 0-1.2.43-2.2 1.13-2.97-.11-.27-.49-1.4.11-2.92 0 0 .93-.3 3.03 1.13a10.6 10.6 0 0 1 5.5 0c2.1-1.43 3.03-1.13 3.03-1.13.6 1.52.22 2.65.11 2.92.7.77 1.13 1.77 1.13 2.97 0 4.22-2.56 5.15-5 5.42.4.34.75 1.01.75 2.05v3.05c0 .3.2.63.76.52A11 11 0 0 0 12 1Z" />
    </svg>
  );
}
function Emblem({ p }) {
  const Icon = emblem[p.icon] || Box;
  return (
    <div className={"emblem color" + p.icon}>
      <Icon size={28} strokeWidth={p.icon === 1 ? 3.3 : 2.2} />
    </div>
  );
}
function Identity({ p, large = false }) {
  return (
    <div className="identity">
      <Emblem p={p} />
      <div>
        <div className="line">
          {large ? <h1>{p.name}</h1> : <h3>{p.name}</h3>}
          {p.verified && (
            <BadgeCheck
              aria-label="Verified repository"
              className="lime"
              size={17}
            />
          )}
        </div>
        <span className="repo">
          <Git />
          {p.repo}
        </span>
      </div>
    </div>
  );
}
function Mark({ p, act }) {
  return (
    <button
      className="mark"
      title={p.saved ? "Remove bookmark" : "Save project"}
      aria-label={(p.saved ? "Unsave " : "Save ") + p.name}
      aria-pressed={p.saved}
      onClick={() => act(p, "save", { saved: !p.saved })}
    >
      <Bookmark size={19} fill={p.saved ? "currentColor" : "none"} />
    </button>
  );
}
function forecast(count) {
  if (count <= 0) return "No full days funded";
  const end = runwayDate(count);
  return end ? "Est. depletion · " + date(end) : "Beyond calendar range";
}
function Meter({ p }) {
  const n = Math.max(0, Math.min(100, (p.days / 60) * 100));
  return (
    <div
      className={
        "meter " + (p.days < 10 ? "low" : p.days < 21 ? "med" : "high")
      }
    >
      <div className="spread">
        <span className="line">
          <Timer size={15} />
          Runway
        </span>
        <strong>
          {p.days} {p.days === 1 ? "day" : "days"} left
        </strong>
      </div>
      <div className="track" title="Estimated runway · 60-day scale">
        <div style={{ width: n + "%" }} />
      </div>
      <div className="spread horizon">
        <span className="line">
          <CalendarDays size={14} />
          {forecast(p.days)}
        </span>
        {emergency(p) && (
          <span className="line urgent">
            <Flame size={14} />
            Urgent
          </span>
        )}
      </div>
    </div>
  );
}
function Header({ go, path, open, data }) {
  return (
    <header>
      <div className="page header-line">
        <button className="logo" onClick={() => go("/")}>
          <Logo />
          KeepAlive
        </button>
        <nav aria-label="Main">
          {nav.map(([link, title, Icon]) => (
            <button
              className={path === link ? "current" : ""}
              aria-current={path === link ? "page" : undefined}
              key={title}
              onClick={() => go(link)}
            >
              <Icon size={20} aria-hidden="true" />
              {title}
            </button>
          ))}
        </nav>
        <div className="row actions">
          <button onClick={() => open("help")} className="demo">
            <i />
            {data.browser
              ? "Browser demo"
              : data.sandbox
                ? "Sandbox"
                : "Demo mode"}
          </button>
          <button className="btn primary add" onClick={() => open("add")}>
            <Plus size={17} />
            Add project
          </button>
        </div>
      </div>
    </header>
  );
}
function Hero({ projects, browser, open }) {
  const stats = [
    [Box, projects.length, "Projects"],
    [Users, total(projects.map((p) => p.backers)), "Sponsors"],
    [Coins, money(total(projects.map((p) => p.funded))), "Funded"],
  ];
  return (
    <section className="hero">
      <div className="stars">
        {Array.from({ length: 66 }, (_, i) => (
          <i
            key={i}
            style={{
              left: ((i * 47 + 25) % 100) + "%",
              top: ((i * i * 37 + 3 * i) % 99) + "%",
              opacity: 0.2 + ((i * 43) % 75) / 100,
            }}
          />
        ))}
      </div>
      <div className="gridlines" />
      <Scene />
      <div className="copy">
        <h1>
          Keep open source <strong>alive.</strong>
        </h1>
        <p>
          {browser ? (
            <>
              Try a sponsorship with simulated USDC.
              <br className="desktop" /> Demo data stays in this browser.
            </>
          ) : (
            <>
              Sponsor the servers, databases, and APIs behind
              <br className="desktop" /> the projects you love.
            </>
          )}
        </p>
        <button className="btn primary try-demo" onClick={() => open("tour")}>
          <CirclePlay size={18} /> Try guided demo
        </button>
        <div className="stats">
          {stats.map(([Icon, n, label]) => (
            <div key={label}>
              <Icon size={18} />
              <b>{n}</b>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
function Card({ p, go, open, act }) {
  return (
    <article className="card">
      <div className="spread top">
        <Identity p={p} />
        <Mark p={p} act={act} />
      </div>
      <button
        className="stretched"
        onClick={() => go("/project/" + p.id)}
        aria-label={"View " + p.name}
      />
      <p>{p.description}</p>
      <Meter p={p} />
      <div className="spread card-foot">
        <span className="line">
          <Users size={15} />
          {p.backers} sponsor{p.backers !== 1 ? "s" : ""}
        </span>
        <button className="btn fund" onClick={() => open("fund", p)}>
          <Heart size={15} />
          Sponsor
        </button>
      </div>
    </article>
  );
}
function Directory({ projects, go, open, act, my, browser }) {
  const urgentCount = projects.filter(emergency).length;
  const [filter, setFilter] = useState(my ? "Managed" : "All projects"),
    [sort, setSort] = useState("Featured"),
    [term, setTerm] = useState("");
  let list = projects.filter(
    (p) =>
      (filter === "All projects" ||
        filter === p.kind ||
        (filter === "Urgent" && emergency(p)) ||
        (filter === "Needs funding" && p.days < 10) ||
        (filter === "Managed" && p.mine) ||
        (filter === "Saved" && p.saved) ||
        (filter === "Sponsored" &&
          (p.sponsored || p.receipts.some((r) => r.mine)))) &&
      (p.name + " " + p.repo + " " + p.description)
        .toLowerCase()
        .includes(term.toLowerCase()),
  );
  if (
    sort === "Shortest runway" ||
    (filter === "Urgent" && sort === "Featured")
  )
    list.sort((a, b) => a.days - b.days);
  if (sort === "Most funded") list.sort((a, b) => b.funded - a.funded);
  if (sort === "Most sponsors") list.sort((a, b) => b.backers - a.backers);
  return (
    <>
      {!my && <Hero projects={projects} browser={browser} open={open} />}
      <div className="spread section-title">
        <h2>
          {my ? "My projects" : "Explore projects"}{" "}
          <span className="number">{list.length}</span>
        </h2>
        <div className="row tools">
          <label className="search">
            <Search size={16} />
            <input
              type="search"
              aria-label="Search projects"
              placeholder="Search projects..."
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
          </label>
          <label className="select">
            <ArrowDownUp size={15} />
            <select
              aria-label="Sort projects"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              {[
                "Featured",
                "Shortest runway",
                "Most funded",
                "Most sponsors",
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <ChevronDown size={15} />
          </label>
        </div>
      </div>
      <div className="filters">
        {(my
          ? ["Managed", "Sponsored", "Saved"]
          : ["All projects", "Urgent", "Needs funding", ...kinds, "Saved"]
        ).map((k) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            aria-pressed={k === filter}
          >
            {k === "Urgent" && <Flame className="urgent" size={15} />}
            {k === "Saved" && <Bookmark size={14} />}
            {k}
            {k === "Urgent" && ` · ${urgentCount}`}
          </button>
        ))}
      </div>
      {!my && (
        <p className="fine directory-hint">
          {filter === "Urgent"
            ? "Less than 7 days funded. "
            : filter === "Needs funding"
              ? "Less than 10 days funded. "
              : ""}
          Estimates use current balances and monthly costs. Includes
          illustrative projects and test funding.
        </p>
      )}
      {list.length ? (
        <div className="cards">
          {list.map((p) => (
            <Card key={p.id} {...{ p, go, open, act }} />
          ))}
        </div>
      ) : (
        <div className="empty panel">
          <h3>{term ? "No matches" : "No projects here yet"}</h3>
          <button
            className="btn"
            onClick={() => {
              setTerm("");
              if (my) go("/");
              else setFilter("All projects");
            }}
          >
            Browse all projects
          </button>
        </div>
      )}
    </>
  );
}
function Feed({ projects, go, single }) {
  const items = projects
    .flatMap((p) => p.receipts.map((r) => ({ ...r, p })))
    .sort((a, b) => b.time - a.time);
  return (
    <div className="panel feed">
      <h3>
        {single && projects[0]?.browser
          ? "Demo receipts"
          : single
            ? "Public receipts"
            : "Recent activity"}
      </h3>
      {!items.length && <p>Funding and card receipts will appear here.</p>}
      {items.map((r, i) => (
        <button
          className="spread item"
          key={i}
          onClick={() => go("/project/" + r.p.id)}
        >
          <span className="row">
            <span className={"receipt-icon " + r.kind}>
              {r.kind === "fund" ? (
                <Heart size={17} />
              ) : (
                <ReceiptText size={17} />
              )}
            </span>
            <span>
              {!single && r.p.name + " · "}
              {r.kind === "fund"
                ? (r.mine ? "Your sponsorship" : "Sponsorship") +
                  " · " +
                  r.label
                : r.label + (r.kind === "refund" ? " · refund" : "")}
              <small>
                {date(r.time)} · {r.p.sandbox ? "Vibed sandbox" : "Demo"}
              </small>
            </span>
          </span>
          <b className={r.amount > 0 ? "lime" : ""}>
            {r.amount > 0 ? "+" : "−"}
            {money(Math.abs(r.amount))}
          </b>
        </button>
      ))}
    </div>
  );
}
function Detail({ p, go, open, act }) {
  const [copied, copy] = useState(false),
    [shared, share] = useState(false);
  const link = location.origin + "/project/" + p.id;
  const badge = location.origin + "/badge/" + p.id + ".svg";
  const markdown = `[![KeepAlive runway](${badge})](${link})`;
  return (
    <>
      <button className="back" onClick={() => go("/")}>
        <ArrowLeft size={16} /> Explore projects
      </button>
      <div className="spread title-row">
        <Identity p={p} large />
        <div className="row">
          <Mark p={p} act={act} />
          {p.mine && (
            <button className="btn" onClick={() => open("manage", p)}>
              <Settings2 size={16} /> Manage
            </button>
          )}
        </div>
      </div>
      <p className="intro">{p.description}</p>
      <div className="line fine">
        {p.sandbox
          ? "Vibed sandbox"
          : p.sample
            ? "Sample project"
            : "Local simulation"}{" "}
        · {p.kind} ·{" "}
        {p.verified
          ? "Repository verified"
          : p.sample
            ? "Illustrative data"
            : "Repository unverified"}
      </div>
      <div className="detail-grid">
        <aside>
          <div className="panel summary">
            <section className="mini">
              <Scene level={p.days} />
            </section>
            <span className="line">
              <Wallet size={17} />
              Virtual card balance
            </span>
            <h2>{money(p.balance)}</h2>
            <Meter p={p} />
            {emergency(p) && (
              <p className="urgent-note">
                Less than a week funded.{" "}
                {money(Math.ceil((p.monthly * 7) / 30) - p.balance)} short of 7
                full days.
              </p>
            )}
            <div className="spread">
              <span>Monthly costs</span>
              <b>{money(p.monthly)}</b>
            </div>
            <div className="spread">
              <span>Total sponsored</span>
              <b>{money(p.funded)}</b>
            </div>
            <div className="spread">
              <span>Sponsors</span>
              <b>{p.backers}</b>
            </div>
            <button
              className="btn primary full"
              onClick={() => open("fund", p)}
            >
              <Heart size={17} /> Sponsor this project
            </button>
            <p className="fine">
              {p.sandbox ? "Vibed sandbox · USDC on Solana" : "Simulated USDC"}{" "}
              · No real funds
            </p>
          </div>
          <div className="panel badge">
            {" "}
            {p.browser ? (
              <>
                <h3>README badge preview</h3>
                <div className="line fine">
                  <Activity size={17} className="lime" /> KeepAlive · Demo ·{" "}
                  {p.days}d funded
                </div>
                <p className="fine">
                  Saved only in this browser. Shared sponsorship links and live
                  README badges require a shared database.
                </p>
              </>
            ) : (
              <>
                <h3>Share this project</h3>
                <button
                  className="btn full"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(link);
                      share(true);
                    } catch {
                      share("manual");
                    }
                  }}
                >
                  <Clipboard size={15} />
                  {shared === true ? "Copied link" : "Copy sponsor link"}
                </button>
                {shared === "manual" && (
                  <input
                    readOnly
                    value={link}
                    onFocus={(e) => e.target.select()}
                  />
                )}
                <h3 className="form-title">Live README badge</h3>
                <img
                  src={badge + "?days=" + p.days}
                  alt={`${p.days} days funded`}
                />
                <button
                  className="btn full"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(markdown);
                      copy(true);
                    } catch {
                      copy("manual");
                    }
                  }}
                >
                  <Clipboard size={15} />
                  {copied === true ? "Copied Markdown" : "Copy Markdown"}
                </button>
                {copied === "manual" && (
                  <textarea
                    readOnly
                    value={markdown}
                    onFocus={(e) => e.target.select()}
                  />
                )}
                <p className="fine">
                  Updates with the balance. Public READMEs require a publicly
                  hosted URL.
                </p>
              </>
            )}
          </div>
        </aside>
        <div className="stack">
          <div className="panel">
            <div className="spread">
              <h3>Monthly infrastructure</h3>
              <b>{money(p.monthly)}/mo</b>
            </div>
            <div className="segments">
              {p.costs.map((cost, i) => (
                <span
                  className={"s" + i}
                  key={i}
                  style={{ width: (cost / p.monthly) * 100 + "%" }}
                />
              ))}
            </div>
            {p.costs.map((cost, i) =>
              cost > 0 ? (
                <div key={i} className="spread cost">
                  <span className="line">
                    <i className={"s" + i} />
                    {categories[i]}
                  </span>
                  <b>{money(cost)}</b>
                </div>
              ) : null,
            )}
            <p className="fine">
              Estimates from the maintainer. Runway = available balance ÷
              monthly costs × 30, rounded down.
            </p>
          </div>
          {p.mine && (
            <div className="panel">
              <div className="spread">
                <h3>Maintainer tools</h3>
                <span className="fine">
                  {p.issued ? "Test card issued" : "Awaiting first load"}
                </span>
              </div>
              <p>
                {p.days <= 7
                  ? "Low balance: seven days or less remaining. "
                  : ""}
                Simulate a provider charge to test a new expense receipt.
              </p>
              <div className="row wrap">
                <button
                  className="btn"
                  disabled={p.balance <= 0}
                  onClick={() => open("buy", p)}
                >
                  Test purchase
                </button>
                {p.sandbox && p.issued && (
                  <button className="btn" onClick={() => act(p, "sync")}>
                    Refresh charges
                  </button>
                )}
                {!p.browser && (
                  <button className="btn" onClick={() => open("verify", p)}>
                    {p.verified ? "Refresh GitHub" : "Verify repository"}
                  </button>
                )}
              </div>
              {p.checkedAt && (
                <p className="fine">
                  GitHub Pages: {p.pages} · Checked {date(p.checkedAt)}
                  {p.pushedAt && " · Last push " + date(p.pushedAt)}
                </p>
              )}
            </div>
          )}
          <Feed projects={[p]} go={go} single />
          <p className="fine">
            {!p.browser &&
              "Only the merchant label, amount and date are shared. "}
            A card receipt does not prove that the purchase served this
            repository.
          </p>
        </div>
      </div>
    </>
  );
}
function Budget({ p, submit, busy, provider, browser, shared }) {
  const [costs, set] = useState(
    p ? p.costs.map((n) => n / 100) : [20, 10, 0, 0],
  );
  const cents = costs.map(spend);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit({ ...Object.fromEntries(new FormData(e.target)), costs: cents });
      }}
    >
      <h2>{p ? "Manage costs" : "Add a project"}</h2>
      <p>
        {p
          ? "Adjust your monthly estimates."
          : browser
            ? "Try a project with simulated expenses and funding."
            : "Start a " +
              (provider ? "Vibed sandbox" : "demo") +
              " project. You can verify repository ownership after creation."}
      </p>
      {!p && (
        <>
          <label>
            GitHub repository
            <input
              name="repo"
              required
              placeholder="owner/repository"
              maxLength="140"
            />
          </label>
          <div className="row fields">
            <label>
              Project name
              <input
                required
                minLength="2"
                maxLength="45"
                name="name"
                placeholder="My project"
              />
            </label>
            <label>
              Category
              <select name="kind">
                {kinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Short description
            <textarea
              maxLength="160"
              required
              minLength="2"
              name="description"
              placeholder="What does your project do?"
            />
          </label>
        </>
      )}
      <div className="spread form-title">
        Monthly costs <strong>{money(total(cents))}</strong>
      </div>
      <div className="fields costs">
        {categories.map((c, i) => (
          <label key={i}>
            {c} ($)
            <input
              type="number"
              min="0"
              step=".01"
              max="100000"
              required
              value={costs[i]}
              onChange={(e) =>
                set(costs.map((v, j) => (i === j ? e.target.value : v)))
              }
            />
          </label>
        ))}
      </div>
      <button className="btn primary full" disabled={busy}>
        {p ? "Save budget" : "Create project"}
        <ArrowRight size={16} />
      </button>
      {!p && (
        <p className="fine">
          {browser
            ? "Saved only in this browser. Clearing site data removes your demo."
            : shared
              ? "Anyone with the link can view this project. Verify your repository to list it publicly. Management is tied to this browser."
              : "Project information is public to this instance. Management is tied to this browser."}
        </p>
      )}
    </form>
  );
}
function GuidedDemo({ close }) {
  const [steps] = useState(guidedDemo);
  const [step, setStep] = useState(0);
  const p = steps[step];
  const titles = [
    "A project needs help",
    "Your sponsorship landed",
    "Follow the receipts",
  ];
  const instructions = [
    "Pulseboard budgets $30 a month for hosting and storage. Try adding $10 to its virtual card.",
    "Your $10 covers 10 more days. Now see what happens when the maintainer pays a hosting bill.",
    "The $5 Railway bill reduced runway by 5 days. The public ledger and README badge reflect the new balance.",
  ];
  return (
    <>
      <div className="overline">Guided demo · {step + 1} / 3</div>
      <div aria-live="polite">
        <h2>{titles[step]}</h2>
        <p>{instructions[step]}</p>
        <section className="tour-card">
          <div className="mini">
            <Scene level={p.days} />
          </div>
          <span>Pulseboard · Virtual card</span>
          <b>{money(p.balance)}</b>
          <Meter p={p} />
        </section>
        {p.receipts.map((r) => (
          <div className="spread tour-row" key={r.kind}>
            <span className="line">
              {r.mine ? <Heart size={15} /> : <ReceiptText size={15} />}
              {r.mine ? "Your sponsorship" : r.label + " · Hosting"}
            </span>
            <b className={r.mine ? "lime" : ""}>
              {r.mine ? "+" : "−"}
              {money(Math.abs(r.amount))}
            </b>
          </div>
        ))}
        {step === 2 && (
          <div className="spread tour-row">
            <span>README preview</span>
            <span className="tour-badge">KeepAlive · {p.days}d funded</span>
          </div>
        )}
      </div>
      <button
        className="btn primary full"
        onClick={step === 2 ? close : () => setStep(step + 1)}
      >
        {["Sponsor $10", "Simulate $5 charge", "Explore projects"][step]}{" "}
        <ArrowRight size={16} />
      </button>
      <p className="fine">
        Simulation only. No real funds, account or saved changes.
      </p>
    </>
  );
}
function Sponsor({ p, act, go, close, busy }) {
  const [amount, set] = useState(
      p.checkout ? String(p.checkout.amount / 100) : "25",
    ),
    [purpose, choose] = useState(p.checkout?.purpose || "General"),
    [order, setOrder] = useState(p.checkout || null),
    [phase, step] = useState(p.checkout?.status || "start");
  const value = spend(amount);
  const valid = Number.isSafeInteger(value) && value >= 500 && value <= 100000;
  const estimate = valid ? calcFees(value, !p.issued) : 0;
  const after = valid
    ? days(Math.max(0, p.balance + value), p.monthly)
    : p.days;
  const [start] = useState(p.days);
  if (phase === "completed")
    return (
      <div className="success">
        <div className="success-mark">
          <Check size={38} />
        </div>
        <h2>Project funded</h2>
        <p>
          {money(value)} added to {p.name}’s {p.sandbox ? "sandbox" : "demo"}{" "}
          virtual card.
        </p>
        <div className="delta">
          <span>{start}d</span>
          <ArrowRight />
          <b>{p.days}d</b>
        </div>
        <p>
          Your {money(value)} covers {coverage(value, p.monthly)} at the current
          budget.
        </p>
        <small>{forecast(p.days)} · No real money moved</small>
        <button
          className="btn primary full"
          onClick={() => go("/project/" + p.id)}
        >
          {p.browser ? "See demo receipt" : "See public receipt"}{" "}
          <ArrowRight size={17} />
        </button>
      </div>
    );
  const frozen = phase !== "start";
  async function next(e) {
    e.preventDefault();
    if (!order) {
      const data = await act(p, "quote", { amount: value, purpose });
      if (data) {
        setOrder(data);
        step(data.status || "waiting");
      }
    } else {
      const paid = await act(p, "pay", { id: order.id });
      if (paid) step(paid.status);
    }
  }
  return (
    <form onSubmit={next}>
      <div className="overline">
        {p.sandbox ? "Vibed sandbox" : "Demo checkout"} · Solana
      </div>
      <h2>Sponsor {p.name}</h2>
      <p>No real money moves. Only the load goes to the project.</p>
      <label>
        Amount to load (USDC)
        <input
          disabled={frozen || busy}
          type="number"
          required
          min="5"
          max="1000"
          step=".01"
          value={amount}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {!frozen && (
        <div className="row chips">
          {[10, 25, 50, 100].map((n) => (
            <button
              disabled={busy}
              type="button"
              key={n}
              className="btn"
              aria-pressed={+amount === n}
              onClick={() => set(String(n))}
            >
              ${n}
            </button>
          ))}
        </div>
      )}
      <label>
        Funding preference
        <select
          disabled={frozen || busy}
          value={purpose}
          onChange={(e) => choose(e.target.value)}
        >
          {["General", ...categories.filter((_, i) => p.costs[i])].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <p className="fine">
        Your preference is shown on the receipt, not enforced at checkout. The
        card can pay other merchants.
      </p>
      {valid && (
        <div className="breakdown">
          <p className="impact" aria-live="polite">
            Your {money(value)} covers{" "}
            <strong>{coverage(value, p.monthly)}</strong> at {money(p.monthly)}
            /month.
          </p>
          <div className="spread">
            Estimated runway
            <b className="lime">
              {p.days} → {after} days
            </b>
          </div>
          <div className="spread">{forecast(after)}</div>
          <div className="spread">
            Virtual card load<b>{money(value)}</b>
          </div>
          <div className="spread">
            {!order ? "Est. " : ""}
            {(order ? order.first : !p.issued)
              ? "Issue + load fees"
              : "Load fee"}
            <b>{money(order ? order.total - value : estimate)}</b>
          </div>
          <div className="spread">
            Total test USDC
            <b>{money(order ? order.total : value + estimate)}</b>
          </div>
        </div>
      )}
      {["failed", "expired", "underpaid"].includes(phase) ? (
        <p className="alert">
          Payment {phase}. No sponsorship credited. Close to restart.
        </p>
      ) : (
        <button className="btn primary full" disabled={busy || !valid}>
          {busy
            ? "Checking…"
            : !frozen
              ? "Review sponsorship"
              : phase === "waiting"
                ? "Confirm test payment"
                : "Check payment status"}{" "}
          <ArrowRight size={16} />
        </button>
      )}
      {order && (
        <p className="fine">
          {phase === "waiting"
            ? "Quote ready. Confirm to simulate the payment."
            : "Status: " + phase}
        </p>
      )}
    </form>
  );
}
function Purchase({ p, act, close, busy }) {
  const [requestId] = useState(() => crypto.randomUUID());
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(e.target));
        if (
          await act(p, "purchase", {
            ...data,
            amount: spend(data.amount),
            requestId,
          })
        )
          close();
      }}
    >
      <h2>Test purchase</h2>
      <p>
        Simulate an expense on the project’s virtual card. Current balance:{" "}
        {money(p.balance)}.
      </p>
      <label>
        Merchant
        <select name="merchant">
          {[
            "Railway",
            "Supabase",
            "Vercel",
            "OpenAI",
            "Cloudflare",
            "GitHub",
            "Anthropic",
          ].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <label>
        Purchase amount ($)
        <input
          required
          type="number"
          step=".01"
          name="amount"
          min=".01"
          max={p.balance / 100}
          defaultValue={Math.min(10, p.balance / 100)}
        />
      </label>
      <button disabled={busy} className="btn primary full">
        Simulate charge
      </button>
    </form>
  );
}
function Modal({ children, close, busy, label = "Project actions" }) {
  const ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !busy) close();
      }}
    >
      <section className="modal">
        <button
          aria-label="Close"
          disabled={busy}
          className="close"
          onClick={close}
        >
          <X size={20} />
        </button>
        {children}
      </section>
    </dialog>
  );
}

function App() {
  const [path, setPath] = useState(location.pathname),
    [panel, setPanel] = useState(() =>
      location.pathname === "/" &&
      new URLSearchParams(location.search).get("demo") === "1"
        ? { type: "tour" }
        : null,
    ),
    [data, setData] = useState({ projects: [] }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [ready, setReady] = useState(false);
  const projects = data.projects;
  const project = projects.find((p) => path === "/project/" + p.id);
  const p = projects.find((p) => p.id === panel?.id);
  const sequence = useRef(0);
  async function refresh() {
    const version = ++sequence.current;
    const state = await api("state");
    if (sequence.current === version) {
      setData(state);
      setReady(true);
    }
  }
  function close() {
    if (location.search === "?demo=1")
      history.replaceState({}, "", location.pathname);
    setPanel(null);
    setError("");
  }
  function open(type, item) {
    setError("");
    setPanel({ type, id: item?.id });
  }
  function go(url) {
    close();
    if (location.pathname !== url) history.pushState({}, "", url);
    setPath(url);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    const pop = () => {
      close();
      setPath(location.pathname);
    };
    window.addEventListener("popstate", pop);
    refresh().catch((e) => setError(e.message));
    const sync = () => {
      if (browserApi) refresh().catch((e) => setError(e.message));
    };
    window.addEventListener("storage", sync);
    const timer = setInterval(() => {
      if (!document.hidden && !browserApi) refresh().catch(() => {});
    }, 12000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("storage", sync);
      window.removeEventListener("popstate", pop);
    };
  }, []);
  async function act(pr, op, body = {}) {
    setBusy(true);
    setError("");
    try {
      const res = await api(pr ? `projects/${pr.id}/${op}` : "projects", body);
      await refresh();
      return res;
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const message = error && (
    <div role="alert" className="alert">
      {error}
    </div>
  );
  return (
    <>
      <Header {...{ go, path, open, data }} />
      <main className="page">
        {!panel && message}
        {!ready ? (
          error ? (
            <button className="btn" onClick={() => location.reload()}>
              Retry
            </button>
          ) : (
            <p>Opening the project directory…</p>
          )
        ) : path === "/card" ? (
          <React.Suspense fallback={<p>Opening your virtual card…</p>}>
            <PersonalCard
              api={api}
              sandbox={data.sandbox}
              revision={data.cardRevision}
              Modal={Modal}
              Scene={Scene}
              Logo={Logo}
            />
          </React.Suspense>
        ) : path === "/activity" ? (
          <>
            <h2 className="heading">Activity</h2>
            <Feed projects={projects} go={go} />
          </>
        ) : project ? (
          <Detail p={project} {...{ open, go, act }} />
        ) : path.startsWith("/project/") ? (
          <p>
            Project not found.{" "}
            <button onClick={() => go("/")}>Explore projects</button>
          </p>
        ) : (
          <Directory
            key={path}
            {...{ projects, go, act, open }}
            browser={data.browser}
            my={path === "/my-projects"}
          />
        )}
        <footer className="spread">
          <button onClick={() => open("help")}>
            <CircleHelp size={16} /> How it works
          </button>
          <span>Test data only · Solana + Vibed</span>
        </footer>
      </main>
      {panel && (
        <Modal
          close={close}
          busy={busy}
          label={panel.type === "tour" ? "Guided demo" : "Project actions"}
        >
          {panel.type === "tour" ? (
            <GuidedDemo close={close} />
          ) : panel.type === "help" ? (
            <>
              <h2>How KeepAlive works</h2>
              <p>
                Supporters fund the infrastructure behind a public project.
                Contributions increase its virtual card balance. Expenses
                decrease it.
              </p>
              <h3>Try it yourself</h3>
              <p>
                Open a project, review a sponsorship and confirm the test
                payment. Add your own project to test provider charges and{" "}
                {data.browser
                  ? "preview the runway badge. This demo saves changes in your browser only."
                  : "create an updating GitHub badge."}
              </p>
              <p className="fine">
                Sample projects and statistics are illustrative.{" "}
                {data.sandbox
                  ? "New projects use the Vibed sandbox."
                  : "This instance uses local simulation only."}{" "}
                No live payments or real balances. Sandbox card details stay
                private to the issuing browser. Sponsor counts use browser
                sessions, not verified individuals.
              </p>
              <button className="btn primary full" onClick={close}>
                Got it
              </button>
            </>
          ) : panel.type === "fund" ? (
            <Sponsor {...{ p, act, go, close, busy }} />
          ) : panel.type === "buy" ? (
            <Purchase {...{ p, act, close, busy }} />
          ) : panel.type === "verify" ? (
            <>
              <h2>Verify GitHub</h2>
              <p>
                Check the public repository {p.repo} and its GitHub Pages site.
                Only public data is requested.
              </p>
              {!p.verified && (
                <>
                  <p>Add this marker to the README on the default branch:</p>
                  <code>{`<!-- ${p.proof} -->`}</code>
                </>
              )}
              <button
                className="btn primary full"
                disabled={busy}
                onClick={async () => {
                  if (await act(p, "verify")) close();
                }}
              >
                Check repository
              </button>
            </>
          ) : (
            <Budget
              {...{ p, busy }}
              provider={data.sandbox}
              browser={data.browser}
              shared={data.shared}
              submit={async (b) => {
                const result = await act(p, "budget", b);
                if (result) go("/project/" + (result.id || p.id));
              }}
            />
          )}
          {message}
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
