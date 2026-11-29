import pg from "pg";
import { readFile } from "node:fs/promises";
import { createApp } from "./app.mjs";
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  connectionTimeoutMillis: 5000,
  statement_timeout: 10000,
});
await pool.query(
  await readFile(new URL("./schema.sql", import.meta.url), "utf8"),
);
const server = createApp(pool, {
  origin: process.env.APP_ORIGIN,
  secure: process.env.COOKIE_SECURE !== "false",
}).listen(Number(process.env.PORT ?? 3000), "0.0.0.0");
process.on("SIGTERM", () => server.close(() => pool.end()));
