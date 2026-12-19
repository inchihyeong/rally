import express from "express";
import { createServer } from "vite";
import { open, call } from "../demo/db.mjs";
import { dispatch } from "../../backend/supabase/functions/_shared/dispatch.mjs";
import * as push from "web-push";
import fs from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const db = await open(join(root, ".demo-v3"));
const keyPath = join(root, ".keys");
if (!fs.existsSync(keyPath))
  fs.writeFileSync(keyPath, JSON.stringify(push.generateVAPIDKeys()));
const keys = JSON.parse(fs.readFileSync(keyPath, "utf8"));
push.setVapidDetails(
  "mailto:demo@example.com",
  keys.publicKey,
  keys.privateKey,
);
const app = express();
// Keep local files out of Vite's SPA fallback after moving the web root.
app.use((req, res, next) => {
  if (/^\/\.(?:keys|demo[^/]*|env[^/]*|git)(?:\/|$)/i.test(req.path))
    return res.sendStatus(403);
  next();
});
app.use(
  "/api",
  (req, res, next) => {
    if (
      !["localhost:5173", "127.0.0.1:5173"].includes(req.headers.host) ||
      (req.headers.origin &&
        req.headers.origin !== "http://" + req.headers.host) ||
      (req.method === "POST" && !req.is("application/json"))
    )
      return res.sendStatus(403);
    next();
  },
  express.json(),
);
app.get("/api/key", (req, res) => res.json(keys.publicKey));
app.post("/api/:name", async (req, res) => {
  try {
    const { op, p, ticket, choice } = req.body;
    if (req.params.name === "click")
      return res.json(
        (await db.query("select rally_click($1,$2) ok", [ticket, choice]))
          .rows[0].ok,
      );
    if (op === "deleteUser") throw Error("체험 계정은 삭제할 수 없습니다.");
    if (op === "demoRegister") {
      const uid = (
        await db.query("insert into auth.users default values returning id")
      ).rows[0].id;
      return res.json(await call(db, "profile", { name: p.name }, uid));
    }
    res.json(await call(db, op, p, req.body.demoUid || undefined));
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
});
const rpc = async (name, args) =>
  name === "rally_claim"
    ? (await db.query("select rally_claim() jobs")).rows[0].jobs
    : db.query("select rally_ack($1,$2)", [args.sent, args.expired]);
setInterval(() => dispatch(push, rpc).catch(console.error), 60000);
const vite = await createServer({
  root: join(root, "frontend"),
  server: {
    middlewareMode: true,
    watch: { ignored: ["**/.demo*/**", "**/screens/**"] },
    hmr: { host: "127.0.0.1" },
    fs: {
      allow: [join(root, "frontend"), join(root, "node_modules")],
      deny: ["**/.demo*/**", "**/.keys", "**/.env*", "**/.git/**"],
    },
  },
});
app.use(vite.middlewares);
app.listen(5173, "127.0.0.1", () => console.log("http://127.0.0.1:5173"));
