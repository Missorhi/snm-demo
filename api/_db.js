const { Pool } = require('pg');
const URL_ = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
let pool, ready;
const SCHEMA = `
create table if not exists snm_user (name text primary key, role text not null, pass text not null, fails int not null default 0, locked_until bigint not null default 0);
create table if not exists snm_session (hash text primary key, name text not null references snm_user(name) on delete cascade, until bigint not null);
create table if not exists snm_connection (name text primary key, config jsonb not null, secret text, changed_by text not null, changed_ms bigint not null);
create table if not exists snm_source (name text primary key, config jsonb not null, cursor text not null default '', busy_until bigint not null default 0, read_ms bigint, error text, registry jsonb, registry_ms bigint);
create table if not exists snm_decision (source text not null references snm_source(name) on delete cascade, event_id text not null, at_ms bigint not null, version text, step text, case_ref text, outcome text not null, zone int, hits jsonb not null, primary key (source, event_id));
create index if not exists snm_decision_at on snm_decision (source, at_ms);
create table if not exists snm_hit (source text not null, event_id text not null, rule_id text not null, result text not null, step text, at_ms bigint not null, primary key (source, event_id, rule_id), foreign key (source, event_id) references snm_decision (source, event_id) on delete cascade);
create index if not exists snm_hit_at on snm_hit (source, at_ms);
create table if not exists snm_log (at_ms bigint not null, who text not null, what text not null, detail text);`;
async function db() {
  if (!URL_) throw Object.assign(new Error('Chưa có database'), { code: 503 });
  pool ??= new Pool({ connectionString: URL_, max: 4, connectionTimeoutMillis: 8000, idleTimeoutMillis: 10000, query_timeout: 20000 });
  // one statement batch under a lock: two instances that start together would race on "create table"
  ready ??= (async () => { const c = await pool.connect(); try { await c.query(`begin; select pg_advisory_xact_lock(5005); ${SCHEMA} commit`); } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); } })().catch(e => { ready = null; throw e; });
  await ready; return pool;
}
const q = async (sql, args) => (await (await db()).query(sql, args)).rows;
async function tx(work) { const c = await (await db()).connect(); try { await c.query('begin'); const r = await work(async (s, a) => (await c.query(s, a)).rows); await c.query('commit'); return r; } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); } }
module.exports = { q, tx, has: !!URL_ };
