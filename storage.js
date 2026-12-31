import { AsyncLocalStorage } from "node:async_hooks";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { examples, kinds, days } from "./shared.js";
import { requireThat as check } from "./providers.js";

const schema = [
  `CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, data TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY)`,
  `CREATE TABLE IF NOT EXISTS personal_cards(owner TEXT PRIMARY KEY, card TEXT UNIQUE NOT NULL, state TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS saves("user" TEXT, project TEXT, PRIMARY KEY("user",project))`,
  `CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, project TEXT,"user" TEXT, data TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY)`,
  `CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY, project TEXT,"user" TEXT,kind TEXT,amount INTEGER,label TEXT,time BIGINT)`,
  `CREATE INDEX IF NOT EXISTS ledger_by_project ON ledger(project,time DESC)`,
  `CREATE TABLE IF NOT EXISTS limits(bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires BIGINT NOT NULL)`,
];

export function openStore({ file, databaseUrl, pool, clock }) {
  const postgres =
    pool ||
    (databaseUrl &&
      new pg.Pool({
        connectionString: databaseUrl,
        max: 4,
        connectionTimeoutMillis: 8000,
        idleTimeoutMillis: 10000,
        allowExitOnIdle: true,
      }));
  const sqlite = postgres ? null : new DatabaseSync(file);
  sqlite?.exec("PRAGMA journal_mode=WAL");
  const context = new AsyncLocalStorage();
  async function rows(sql, ...values) {
    if (!postgres) return sqlite.prepare(sql).all(...values);
    let n = 0;
    return (
      await (context.getStore() || postgres).query(
        sql.replaceAll("?", () => "$" + ++n),
        values,
      )
    ).rows;
  }
  const one = async (...args) => (await rows(...args))[0];
  const exists = async (...args) => !!(await one(...args));
  const run = async (...args) => {
    await rows(...args);
  };
  let localQueue = Promise.resolve();
  async function transaction(key, fn) {
    if (context.getStore()) return fn();
    const client = postgres ? await postgres.connect() : sqlite;
    const work = () =>
      context.run(client, async () => {
        try {
          await run(postgres ? "BEGIN" : "BEGIN IMMEDIATE");
          if (postgres)
            await run("SELECT pg_advisory_xact_lock(hashtext(?))", key);
          const result = await fn();
          await run("COMMIT");
          return result;
        } catch (err) {
          await run("ROLLBACK").catch(() => {});
          throw err;
        } finally {
          if (postgres) client.release();
        }
      });
    if (postgres) return work();
    const result = localQueue.then(work);
    localQueue = result.catch(() => {});
    return result;
  }
  const save = (p) =>
    run(
      "INSERT INTO projects VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
      p.id,
      JSON.stringify(p),
    );
  async function get(id) {
    const row = await one("SELECT data FROM projects WHERE id=?", id);
    check(row, "Project not found.", 404);
    return JSON.parse(row.data);
  }
  const projects = async () =>
    (await rows("SELECT data FROM projects")).map((r) => JSON.parse(r.data));
  const entry = (id, p, user, kind, amount, label, time = clock()) =>
    run(
      "INSERT INTO ledger VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
      id,
      p.id,
      user,
      kind,
      amount,
      label,
      time,
    );
  const store = (o) =>
    run(
      "INSERT INTO orders VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
      o.id,
      o.project,
      o.user,
      JSON.stringify(o),
    );
  const order = async (id) => {
    const row = await one("SELECT data FROM orders WHERE id=?", id);
    check(row, "Order not found.", 404);
    return JSON.parse(row.data);
  };
  const providerOrder = (id) =>
    one(
      postgres
        ? "SELECT data FROM orders WHERE data::jsonb->>'provider'=?"
        : "SELECT data FROM orders WHERE json_extract(data,'$.provider')=?",
      id,
    );
  const initialize = () =>
    transaction("keepalive:schema", async () => {
      for (const statement of schema) await run(statement);
      const seeded = new Set(
        (await rows("SELECT id FROM projects")).map((r) => r.id),
      );
      const now = clock(),
        day = 86400000;
      for (const [
        id,
        name,
        repo,
        k,
        description,
        usd,
        balance,
        backers,
        icon,
      ] of examples) {
        if (seeded.has(id)) continue;
        const p = {
          id,
          name,
          repo,
          kind: kinds[k],
          description,
          costs: usd.map((c) => 100 * c),
          backers,
          icon,
          sample: true,
          card: "example-" + id,
          created: now - 32 * day,
        };
        await save(p);
        await entry(
          randomUUID(),
          p,
          null,
          "fund",
          balance * 100 + p.costs.reduce((a, b) => a + b, 0),
          "Community funding",
          now - 29 * day,
        );
        for (const [i, cost] of p.costs.entries()) {
          if (cost)
            await entry(
              randomUUID(),
              p,
              null,
              "expense",
              -cost,
              ["Railway", "Supabase", "OpenAI", "GitHub"][i],
              now - (i + 1) * day,
            );
        }
      }
    });
  let ready;
  const init = () =>
    (ready ??= initialize().catch((err) => {
      ready = undefined;
      throw err;
    }));
  const aggregate = `SELECT project, sum(amount) balance,
    sum(CASE WHEN kind='fund' THEN amount ELSE 0 END) funded,
    count(distinct CASE WHEN kind='fund' THEN "user" END) backers FROM ledger`;
  const summarize = (p, r) => {
    const monthly = p.costs.reduce((a, b) => a + b, 0),
      balance = Number(r?.balance || 0);
    return {
      balance,
      funded: Number(r?.funded || 0),
      backers: Number(r?.backers || 0) + (p.backers || 0),
      monthly,
      days: days(Math.max(0, balance), monthly),
    };
  };
  const stats = async (p) =>
    summarize(
      p,
      await one(aggregate + " WHERE project=? GROUP BY project", p.id),
    );
  async function directory(user, selected) {
    const [all, totals, receipts, saves, funds] = await Promise.all([
      projects(),
      rows(aggregate + " GROUP BY project"),
      rows(
        `SELECT project,kind,amount,label,time,mine FROM (
        SELECT project,kind,amount,label,time,"user"=? AS mine,
        row_number() OVER (PARTITION BY project ORDER BY time DESC,id DESC) AS pos FROM ledger
      ) recent WHERE pos<=40 ORDER BY time DESC,pos`,
        user,
      ),
      rows('SELECT project FROM saves WHERE "user"=?', user),
      rows(
        `SELECT DISTINCT project FROM ledger WHERE "user"=? AND kind='fund'`,
        user,
      ),
    ]);
    const byId = new Map(totals.map((t) => [t.project, t]));
    const history = new Map();
    for (const { project, kind, amount, label, time, mine } of receipts) {
      if (!history.has(project)) history.set(project, []);
      history
        .get(project)
        .push({ kind, amount, label, time: Number(time), mine: !!mine });
    }
    const sponsored = new Set(funds.map((r) => r.project));
    const saved = new Set(saves.map((r) => r.project));
    return Promise.all(
      all
        .filter(
          (p) =>
            p.sample ||
            p.verified ||
            p.owner === user ||
            p.id === selected ||
            !postgres ||
            saved.has(p.id) ||
            sponsored.has(p.id),
        )
        .sort(
          (a, b) =>
            Number(!!a.sample) - Number(!!b.sample) || b.created - a.created,
        )
        .map(async (p) => {
          const { owner, card, proof, pending, charge, ...safe } = p;
          const prior = pending ? await order(pending) : null;
          const checkout =
            prior?.user === user
              ? {
                  id: prior.id,
                  amount: prior.amount,
                  total: prior.total,
                  purpose: prior.purpose,
                  status: prior.status,
                  first: true,
                }
              : null;
          return {
            ...safe,
            checkout,
            ...summarize(p, byId.get(p.id)),
            issued: !!card,
            mine: user === owner,
            proof: user === owner && !p.verified ? proof : undefined,
            saved: saved.has(p.id),
            sponsored: sponsored.has(p.id),
            receipts: history.get(p.id) || [],
          };
        }),
    );
  }
  async function limit(key, max, interval) {
    const now = clock(),
      end = (Math.floor(now / interval) + 1) * interval;
    const { hits } = await one(
      `INSERT INTO limits VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET
      hits=CASE WHEN limits.expires<=? THEN 1 ELSE limits.hits+1 END,
      expires=excluded.expires RETURNING hits`,
      key,
      end,
      now,
    );
    check(hits <= max, "Too many requests. Try again later.", 429);
    if (hits === 1) await run("DELETE FROM limits WHERE expires<=?", now);
  }
  return {
    init,
    one,
    run,
    exists,
    save,
    get,
    projects,
    entry,
    store,
    order,
    providerOrder,
    stats,
    directory,
    limit,
    exclusive: transaction,
    close: () => (postgres ? postgres.end() : sqlite.close()),
  };
}
