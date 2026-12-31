import {
  examples,
  kinds,
  days,
  calcFees,
  repoPattern,
  categories,
} from "./shared.js";

const key = "keepalive-demo-v1";
const total = (costs) => costs.reduce((sum, x) => sum + x, 0);
function validate(
  ok,
  message = "Check your project details and monthly costs.",
) {
  if (!ok) throw Error(message);
}
function samples() {
  const now = Date.now(),
    day = 86400000;
  return examples.map(
    ([id, name, repo, k, description, usd, remaining, backers, icon]) => {
      const costs = usd.map((x) => x * 100);
      const balance = remaining * 100,
        funded = balance + total(costs);
      const receipts = costs
        .map((cost, i) => ({
          kind: "expense",
          amount: -cost,
          label: ["Railway", "Supabase", "OpenAI", "GitHub"][i],
          time: now - (i + 1) * day,
        }))
        .filter((r) => r.amount);
      receipts.push({
        kind: "fund",
        amount: funded,
        label: "Community funding",
        time: now - 29 * day,
      });
      return {
        id,
        name,
        repo,
        description,
        kind: kinds[k],
        costs,
        balance,
        funded,
        backers,
        icon,
        receipts,
        issued: true,
        sample: true,
      };
    },
  );
}

function update(state, path, b) {
  const projects = state.projects;
  if (path === "state")
    return {
      browser: true,
      projects: projects.map((p) => {
        const monthly = total(p.costs);
        return { ...p, monthly, days: days(p.balance, monthly), browser: true };
      }),
    };
  if (path === "projects") {
    validate(projects.length < 109, "Demo project limit reached.");
    validate(
      repoPattern.test(b.repo) &&
        b.name.trim().length >= 2 &&
        b.description.trim().length >= 2 &&
        kinds.includes(b.kind),
    );
    validate(
      b.costs.every((c) => Number.isSafeInteger(c) && c >= 0) &&
        total(b.costs) > 0,
    );
    const id = crypto.randomUUID();
    projects.unshift({
      ...b,
      id,
      icon: kinds.indexOf(b.kind),
      mine: true,
      balance: 0,
      funded: 0,
      backers: 0,
      receipts: [],
    });
    return { id };
  }
  const [, id, op] = path.split("/");
  const p = projects.find((p) => p.id === id);
  validate(p, "Project not found. Reload the page.");
  if (op === "save") p.saved = b.saved;
  else if (op === "budget") {
    validate(
      p.mine &&
        b.costs.every((c) => Number.isSafeInteger(c) && c >= 0) &&
        total(b.costs) > 0,
    );
    p.costs = b.costs;
  } else if (op === "quote") {
    validate(
      Number.isSafeInteger(b.amount) &&
        b.amount >= 500 &&
        b.amount <= 100000 &&
        ["General", ...categories].includes(b.purpose),
      "Choose $5 to $1,000.",
    );
    const order = {
      id: crypto.randomUUID(),
      amount: b.amount,
      purpose: b.purpose,
      total: b.amount + calcFees(b.amount, !p.issued),
      first: !p.issued,
    };
    p.quote = order;
    return order;
  } else if (op === "pay") {
    if (p.receipts.some((r) => r.id === b.id)) return { status: "completed" };
    const q = p.quote;
    validate(q && q.id === b.id, "Quote changed. Close and review again.");
    p.issued = true;
    p.balance += q.amount;
    p.funded += q.amount;
    if (!p.receipts.some((r) => r.mine)) p.backers++;
    p.receipts.unshift({
      id: q.id,
      kind: "fund",
      amount: q.amount,
      label: q.purpose,
      time: Date.now(),
      mine: true,
    });
    delete p.quote;
    return { status: "completed" };
  } else if (op === "purchase") {
    if (p.receipts.some((r) => r.id === b.requestId)) return { ok: true };
    validate(
      p.mine &&
        Number.isSafeInteger(b.amount) &&
        b.amount > 0 &&
        b.amount <= p.balance,
      "Check the available balance.",
    );
    p.balance -= b.amount;
    p.receipts.unshift({
      id: b.requestId,
      kind: "expense",
      amount: -b.amount,
      label: b.merchant,
      time: Date.now(),
    });
  } else throw Error("Unavailable in browser demo.");
  return { ok: true };
}

// Run the same checkout and charge operations without touching storage or shared projects.
export function guidedDemo() {
  const project = samples().find((p) => p.id === "pulse");
  project.mine = true;
  const state = { projects: [project] };
  const run = (op, body) => update(state, `projects/${project.id}/${op}`, body);
  const start = project.receipts.length;
  const view = () => ({
    ...update(state, "state").projects[0],
    receipts: project.receipts.slice(0, project.receipts.length - start),
  });
  const initial = view();
  const quote = run("quote", { amount: 1000, purpose: "Hosting" });
  run("pay", { id: quote.id });
  const funded = view();
  run("purchase", {
    amount: 500,
    merchant: "Railway",
    requestId: crypto.randomUUID(),
  });
  return [initial, funded, view()];
}

export function browserApi(path, body, storage = localStorage) {
  const action = () => {
    const raw = storage.getItem(key);
    const state = raw ? JSON.parse(raw) : { projects: samples() };
    const result = update(state, path, body);
    if (!raw || body) storage.setItem(key, JSON.stringify(state));
    return result;
  };
  return navigator.locks ? navigator.locks.request(key, action) : action();
}
