import express from "express";
import { rateLimit } from "express-rate-limit";
import {
  randomBytes,
  randomUUID,
  createHash,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
const derive = promisify(scrypt);
export const hash = (text) => createHash("sha256").update(text).digest("hex");
export async function passwordHash(
  password,
  salt = randomBytes(16).toString("hex"),
) {
  const key = await derive(password, salt, 64, {
    N: 32768,
    maxmem: 64 * 1024 * 1024,
  });
  return `${salt}:${key.toString("hex")}`;
}
async function verify(password, stored) {
  const candidate = await passwordHash(password, stored.split(":")[0]);
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(stored));
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validNote(n) {
  return (
    n &&
    uuid.test(n.id) &&
    uuid.test(n.mutation) &&
    Number.isInteger(n.revision) &&
    n.revision >= 0 &&
    typeof n.title === "string" &&
    n.title.length <= 300 &&
    typeof n.body === "string" &&
    n.body.length <= 200000 &&
    typeof n.deleted === "boolean" &&
    Array.isArray(n.tags) &&
    n.tags.length <= 50 &&
    n.tags.every((t) => typeof t === "string" && t.length > 0 && t.length <= 60)
  );
}
export function createApp(pool, { origin, secure = true } = {}) {
  if (!origin) throw new Error("APP_ORIGIN required");
  const app = express();
  app.disable("x-powered-by");
  // Exactly one private reverse proxy; API port is never published in production.
  app.set("trust proxy", 1);
  app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Content-Type-Options", "nosniff");
    next();
  });
  app.use(
    "/api",
    rateLimit({
      windowMs: 60000,
      limit: 180,
      standardHeaders: "draft-8",
      legacyHeaders: false,
    }),
  );
  app.use(express.json({ limit: "256kb" }));
  app.use((req, res, next) => {
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      (req.get("origin") !== origin || !req.is("application/json"))
    )
      return res.status(403).json({ error: "Invalid request origin" });
    next();
  });
  const cookieOptions = {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/",
    maxAge: 30 * 86400000,
  };
  const tokenOf = (req) =>
    /(?:^|;\s*)brain_session=([a-f0-9]{64})(?:;|$)/.exec(
      req.headers.cookie ?? "",
    )?.[1] ?? "";
  async function session(res, id) {
    const token = randomBytes(32).toString("hex");
    await pool.query("DELETE FROM sessions WHERE expires_at < now()");
    await pool.query("INSERT INTO sessions(hash,user_id) VALUES($1,$2)", [
      hash(token),
      id,
    ]);
    res.cookie("brain_session", token, cookieOptions);
  }
  const authLimit = rateLimit({
    windowMs: 15 * 60000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  });
  app.get("/api/health", async (_req, res) => {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  });
  app.post("/api/register", authLimit, async (req, res) => {
    const { email, password, invite } = req.body ?? {};
    if (
      typeof email !== "string" ||
      email.length > 254 ||
      typeof password !== "string" ||
      password.length < 12 ||
      password.length > 256 ||
      typeof invite !== "string" ||
      invite.length !== 64
    )
      return res
        .status(400)
        .json({
          error: "Use your invited email and a password of 12–256 characters",
        });
    const normalized = email.trim().toLowerCase();
    const pre = await pool.query(
      "SELECT 1 FROM invites WHERE hash=$1 AND email=$2 AND expires_at>now()",
      [hash(invite), normalized],
    );
    if (!pre.rowCount)
      return res.status(400).json({ error: "Invalid or expired invitation" });
    const encoded = await passwordHash(password);
    const client = await pool.connect();
    let user;
    try {
      await client.query("BEGIN");
      const found = await client.query(
        "DELETE FROM invites WHERE hash=$1 AND email=$2 AND expires_at>now() RETURNING admin",
        [hash(invite), normalized],
      );
      if (!found.rowCount) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "Invalid or expired invitation" });
      }
      user = (
        await client.query(
          "INSERT INTO users(id,email,password,admin) VALUES($1,$2,$3,$4) RETURNING id,email,admin",
          [randomUUID(), normalized, encoded, found.rows[0].admin],
        )
      ).rows[0];
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
    await session(res, user.id);
    res.status(201).json(user);
  });
  app.post("/api/login", authLimit, async (req, res) => {
    const { email, password } = req.body ?? {};
    if (
      typeof email !== "string" ||
      email.length > 254 ||
      typeof password !== "string" ||
      password.length > 256
    )
      return res.status(400).json({ error: "Invalid credentials" });
    const row = (
      await pool.query("SELECT * FROM users WHERE email=$1", [
        email.trim().toLowerCase(),
      ])
    ).rows[0];
    const dummy = "00000000000000000000000000000000:" + "0".repeat(128);
    const matches = await verify(password, row?.password ?? dummy);
    if (!row || !matches)
      return res.status(401).json({ error: "Email or password is incorrect" });
    await session(res, row.id);
    res.json({ id: row.id, email: row.email, admin: row.admin });
  });
  app.use("/api", async (req, res, next) => {
    const user = (
      await pool.query(
        "SELECT u.id,u.email,u.admin FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=$1 AND s.expires_at>now()",
        [hash(tokenOf(req))],
      )
    ).rows[0];
    if (!user) return res.status(401).json({ error: "Sign in to Brain" });
    if (req.path !== "/me" && req.get("X-Brain-User") !== user.id)
      return res
        .status(403)
        .json({ error: "Account changed; reload this tab" });
    req.user = user;
    next();
  });
  app.get("/api/me", (req, res) => res.json(req.user));
  app.post("/api/logout", async (req, res) => {
    await pool.query("DELETE FROM sessions WHERE hash=$1", [
      hash(tokenOf(req)),
    ]);
    res.clearCookie("brain_session", cookieOptions);
    res.json({ ok: true });
  });
  app.post("/api/invites", async (req, res) => {
    if (!req.user.admin)
      return res.status(403).json({ error: "Admin access required" });
    const email = req.body?.email;
    if (
      typeof email !== "string" ||
      email.length > 254 ||
      !/^\S+@\S+\.\S+$/.test(email)
    )
      return res.status(400).json({ error: "Valid email required" });
    const token = randomBytes(32).toString("hex");
    await pool.query(
      "INSERT INTO invites(hash,email) VALUES($1,$2) ON CONFLICT(email) DO UPDATE SET hash=$1, expires_at=now()+interval '7 days'",
      [hash(token), email.trim().toLowerCase()],
    );
    res.status(201).json({ token, email: email.trim().toLowerCase() });
  });
  // Keyset pages are bounded. Client commits cache only after all pages succeed.
  app.get("/api/notes", async (req, res) => {
    const after = req.query.after ?? "00000000-0000-0000-0000-000000000000";
    if (typeof after !== "string" || !uuid.test(after))
      return res.status(400).json({ error: "Invalid cursor" });
    const { rows } = await pool.query(
      "SELECT * FROM notes WHERE user_id=$1 AND id>$2 ORDER BY id LIMIT 101",
      [req.user.id, after],
    );
    res.json({
      notes: rows.slice(0, 100),
      next: rows.length > 100 ? rows[99].id : null,
    });
  });
  app.put("/api/notes/:id", async (req, res) => {
    const n = req.body;
    if (!validNote(n) || n.id !== req.params.id)
      return res.status(400).json({ error: "Invalid note" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // A user-level lock serializes inserts too; bounded to one sync writer per user.
      await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [
        req.user.id,
      ]);
      const current = (
        await client.query("SELECT * FROM notes WHERE user_id=$1 AND id=$2", [
          req.user.id,
          n.id,
        ])
      ).rows[0];
      if (!current) {
        const count = await client.query(
          "SELECT count(*)::int AS total FROM notes WHERE user_id=$1",
          [req.user.id],
        );
        if (count.rows[0].total >= 5000) {
          await client.query("ROLLBACK");
          return res
            .status(422)
            .json({
              error:
                "Account note limit reached; export notes and contact the administrator",
            });
        }
      }
      if (current?.mutation === n.mutation) {
        await client.query("COMMIT");
        return res.json(current);
      }
      if ((current?.revision ?? 0) !== n.revision) {
        await client.query("ROLLBACK");
        return res
          .status(409)
          .json({ error: "Note changed on another device", current });
      }
      const { rows } = await client.query(
        `INSERT INTO notes(user_id,id,title,body,tags,deleted,mutation) VALUES($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT(user_id,id) DO UPDATE SET title=$3,body=$4,tags=$5,deleted=$6,mutation=$7,revision=notes.revision+1,updated_at=now() RETURNING *`,
        [
          req.user.id,
          n.id,
          n.title,
          n.body,
          JSON.stringify(n.tags),
          n.deleted,
          n.mutation,
        ],
      );
      await client.query(
        "INSERT INTO revisions(user_id,note_id,revision,document) VALUES($1,$2,$3,$4)",
        [req.user.id, n.id, rows[0].revision, JSON.stringify(rows[0])],
      );
      await client.query(
        "DELETE FROM revisions WHERE user_id=$1 AND note_id=$2 AND revision<$3",
        [req.user.id, n.id, rows[0].revision - 29],
      );
      await client.query("COMMIT");
      res.json(rows[0]);
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  });
  app.post("/api/task-intents", async (req, res) => {
    const { noteId, title } = req.body ?? {};
    if (
      !uuid.test(noteId ?? "") ||
      typeof title !== "string" ||
      !title.trim() ||
      title.length > 500
    )
      return res.status(400).json({ error: "Invalid task" });
    const key = hash(noteId + "\n" + title.trim());
    const exists = await pool.query(
      "SELECT 1 FROM notes WHERE user_id=$1 AND id=$2 AND NOT deleted",
      [req.user.id, noteId],
    );
    if (!exists.rowCount)
      return res
        .status(400)
        .json({ error: "Sync this note before creating a task" });
    const result = await pool.query(
      "INSERT INTO task_intents(user_id,key,note_id,title) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING key",
      [req.user.id, key, noteId, title.trim()],
    );
    if (!result.rowCount)
      return res
        .status(409)
        .json({
          error:
            "This action was already submitted. Check Tasks before trying again; Brain will not create a duplicate.",
        });
    res.status(201).json({ key });
  });
  app.put("/api/task-intents/:key", async (req, res) => {
    if (typeof req.body?.taskId !== "string" || req.body.taskId.length > 100)
      return res.status(400).json({ error: "Invalid task ID" });
    await pool.query(
      "UPDATE task_intents SET task_id=$3 WHERE user_id=$1 AND key=$2 AND task_id IS NULL",
      [req.user.id, req.params.key, req.body.taskId],
    );
    res.json({ ok: true });
  });
  app.use((err, _req, res, next) => {
    void next;
    console.error("API error", err.code ?? err.type ?? "internal");
    res
      .status(err.status === 413 ? 413 : 500)
      .json({
        error:
          err.status === 413
            ? "Note is too large"
            : "Request failed; please retry",
      });
  });
  return app;
}
