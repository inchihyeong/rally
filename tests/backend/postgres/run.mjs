// Always start a disposable cluster. Never take a connection URL from the app.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
// Windows initdb requires an ASCII installation path on some systems.
const deps = createRequire(
  process.argv[2] ? resolve(process.argv[2], "package.json") : import.meta.url,
);
const { default: EmbeddedPostgres } = await import(
  pathToFileURL(deps.resolve("embedded-postgres"))
);
const { Client } = deps("pg");
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";
import { runChecks } from "./checks.mjs";
import { checkRpcs } from "./rpcs.mjs";

const host = "127.0.0.1";
const probe = createServer().listen(0, host);
await once(probe, "listening");
const { port } = probe.address();
probe.close();
await once(probe, "close");
const password = randomBytes(32).toString("hex");
const databaseDir = mkdtempSync(join(tmpdir(), "rally-pg-"));
const server = new EmbeddedPostgres({
  databaseDir,
  port,
  password,
  user: "postgres",
  persistent: false,
  authMethod: "scram-sha-256",
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: [
    "-h",
    host,
    "-c",
    "statement_timeout=20000",
    "-c",
    "lock_timeout=15000",
  ],
  onLog(line) {
    if (/FATAL|PANIC/.test(line)) console.error(line);
  },
});
const clients = [];
async function connect() {
  const client = new Client({
    host,
    port,
    user: "postgres",
    database: "postgres",
    password,
    ssl: false,
    connectionTimeoutMillis: 8000,
  });
  await client.connect();
  clients.push(client);
  return client;
}
try {
  await server.initialise();
  await server.start();
  const db = await connect();
  console.log(
    "Local PostgreSQL",
    (await db.query("show server_version")).rows[0].server_version,
  );
  await db.query(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth;
 create table auth.users(id uuid primary key default gen_random_uuid());
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql as $$select coalesce(current_setting('test.jwt',true),'{}')::jsonb$$;`);
  // A hosted migration runner can create roles but cannot grant arbitrary
  // privileges on functions owned by other roles.
  await db.query(`
    create role rally_installer createrole;
    grant create on database postgres to rally_installer;
    grant usage, create on schema public to rally_installer;
    grant usage on schema auth to rally_installer;
    grant references on auth.users to rally_installer;
    set role rally_installer;
  `);
  const dir = new URL("../../../backend/supabase/migrations/", import.meta.url);
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    await db.query(
      "begin;\n" + readFileSync(new URL(file, dir), "utf8") + "\ncommit;",
    );
  }
  await db.query("reset role");
  await checkRpcs(db, connect);
  await runChecks(db, connect);
} finally {
  await Promise.allSettled(clients.map((c) => c.end()));
  await server.stop();
}
