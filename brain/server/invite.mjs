import pg from "pg";
import { randomBytes } from "node:crypto";
import { hash } from "./app.mjs";
const email = process.argv[2]?.trim().toLowerCase();
if (!email || !/^\S+@\S+\.\S+$/.test(email))
  throw new Error("Usage: node invite.mjs email [--admin]");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const token = randomBytes(32).toString("hex");
await pool.query(
  "INSERT INTO invites(hash,email,admin) VALUES($1,$2,$3) ON CONFLICT(email) DO UPDATE SET hash=$1,admin=$3,expires_at=now()+interval '7 days'",
  [hash(token), email, process.argv.includes("--admin")],
);
console.log(token);
await pool.end();
