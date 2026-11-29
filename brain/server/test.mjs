import { test, after, before } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createApp, hash } from "./app.mjs";
const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
let server, base;
const origin = "http://localhost:5192";
before(async () => {
  await pool.query(
    await readFile(new URL("./schema.sql", import.meta.url), "utf8"),
  );
  server = createApp(pool, { origin, secure: false }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  await pool.end();
});
async function request(
  path,
  { user, method = "GET", body, wrongOrigin = false } = {},
) {
  const r = await fetch(base + "/api/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: wrongOrigin ? "https://evil.invalid" : origin,
      ...(user ? { Cookie: user.cookie, "X-Brain-User": user.id } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: r.status,
    body: await r.json(),
    cookie: r.headers.get("set-cookie")?.split(";")[0],
  };
}
async function account(admin = false) {
  const token = "a".repeat(32) + randomUUID().replaceAll("-", "");
  const email = randomUUID() + "@example.test";
  await pool.query("INSERT INTO invites(hash,email,admin) VALUES($1,$2,$3)", [
    hash(token),
    email,
    admin,
  ]);
  const r = await request("register", {
    method: "POST",
    body: { email, password: "A strong test password!", invite: token },
  });
  assert.equal(r.status, 201);
  return { ...r.body, cookie: r.cookie, email, token };
}
test("invite-only registration, one-time codes, CSRF, cookies and logout", async () => {
  const u = await account();
  assert.match(u.cookie, /brain_session=/);
  assert.equal(
    (
      await request("register", {
        method: "POST",
        body: {
          email: u.email,
          password: "A strong test password!",
          invite: u.token,
        },
      })
    ).status,
    400,
  );
  assert.equal((await request("notes")).status, 401);
  assert.equal(
    (
      await request("logout", {
        user: u,
        method: "POST",
        body: {},
        wrongOrigin: true,
      })
    ).status,
    403,
  );
  assert.equal(
    (await request("logout", { user: u, method: "POST", body: {} })).status,
    200,
  );
  assert.equal((await request("notes", { user: u })).status, 401);
});
test("notes are isolated, writes idempotent, conflicts preserve server revision, deletion syncs", async () => {
  const a = await account();
  const b = await account();
  const n = {
    id: randomUUID(),
    mutation: randomUUID(),
    title: "Private",
    body: "Secret",
    tags: ["work"],
    revision: 0,
    deleted: false,
  };
  const first = await request("notes/" + n.id, {
    user: a,
    method: "PUT",
    body: n,
  });
  assert.equal(first.status, 200);
  assert.equal(first.body.revision, 1);
  const retry = await request("notes/" + n.id, {
    user: a,
    method: "PUT",
    body: n,
  });
  assert.equal(retry.body.revision, 1);
  const conflict = await request("notes/" + n.id, {
    user: a,
    method: "PUT",
    body: { ...n, mutation: randomUUID(), body: "Offline edit" },
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.current.body, "Secret");
  assert.deepEqual((await request("notes", { user: b })).body.notes, []);
  const switched = await request("notes", { user: { ...b, id: a.id } });
  assert.equal(switched.status, 403);
  const deleted = await request("notes/" + n.id, {
    user: a,
    method: "PUT",
    body: { ...n, mutation: randomUUID(), revision: 1, deleted: true },
  });
  assert.equal(deleted.body.revision, 2);
  assert.equal(
    (await request("notes", { user: a })).body.notes[0].deleted,
    true,
  );
});
test("admin invitations and duplicate task prevention across devices", async () => {
  const admin = await account(true);
  const member = await account();
  assert.equal(
    (
      await request("invites", {
        user: member,
        method: "POST",
        body: { email: "test@example.test" },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("invites", {
        user: admin,
        method: "POST",
        body: { email: "test@example.test" },
      })
    ).status,
    201,
  );
  const n = {
    id: randomUUID(),
    mutation: randomUUID(),
    title: "Meeting",
    body: "- [ ] Follow up",
    tags: [],
    revision: 0,
    deleted: false,
  };
  await request("notes/" + n.id, { user: member, method: "PUT", body: n });
  const results = await Promise.all(
    [1, 2].map(() =>
      request("task-intents", {
        user: member,
        method: "POST",
        body: { noteId: n.id, title: "Follow up" },
      }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
});
