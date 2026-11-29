if (!process.env.TEST_DATABASE_URL)
  throw new Error("Set TEST_DATABASE_URL to a disposable database");
import {
  chromium,
  expect,
} from "../../node_modules/@playwright/test/index.mjs";
import pg from "../server/node_modules/pg/lib/index.js";
import { randomUUID } from "node:crypto";
import { hash } from "../server/app.mjs";
const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
const token = "b".repeat(32) + randomUUID().replaceAll("-", "");
const email = randomUUID() + "@ui.test";
await pool.query("INSERT INTO invites(hash,email,admin) VALUES($1,$2,true)", [
  hash(token),
  email,
]);
await pool.end();
const browser = await chromium.launch();
const ctx = await browser.newContext();
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(process.env.BRAIN_TEST_URL ?? "http://localhost:5199");
await page.getByLabel("Email", { exact: true }).fill(email);
await page
  .getByLabel("Password", { exact: true })
  .fill("A strong test password!");
await page.getByText("Have an invitation?").click();
await page.getByLabel("Invitation code").fill(token);
await page.getByRole("button", { name: "Create account", exact: true }).click();
await page.getByRole("button", { name: "Write your first note" }).click();
await page.getByLabel("Note title", { exact: true }).fill("Engineering ideas");
await page
  .locator(".brain-editor .cm-content")
  .fill("# First thought\n\n- [ ] Write the proposal");
await page.getByLabel("Note tags", { exact: true }).fill("work, ideas");
await page.getByLabel("Note title", { exact: true }).click();
await page.getByRole("button", { name: "Sync now", exact: true }).click();
await expect(page.locator(".brain-sync [role=status]")).toHaveText("Synced", {
  timeout: 30000,
});
await page.getByRole("button", { name: "Preview", exact: true }).click();
await expect(page.locator(".brain-markdown").getByRole("heading")).toHaveText(
  "First thought",
);
await page.screenshot({ path: "/tmp/brain-desktop.png", fullPage: true });
const ctx2 = await browser.newContext();
const p2 = await ctx2.newPage();
await p2.goto(process.env.BRAIN_TEST_URL ?? "http://localhost:5199");
await p2.getByLabel("Email", { exact: true }).fill(email);
await p2
  .getByLabel("Password", { exact: true })
  .fill("A strong test password!");
await p2.getByRole("button", { name: "Sign in", exact: true }).click();
await expect(
  p2.getByRole("button", { name: /Engineering ideas/ }),
).toBeVisible();
await ctx.setOffline(true);
await page.getByRole("button", { name: "Edit", exact: true }).click();
await page
  .locator(".brain-editor .cm-content")
  .fill("Offline draft kept safely");
await expect(page.locator(".brain-sync [role=status]")).toHaveText(
  "Saved locally",
);
await ctx.setOffline(false);
await page.getByRole("button", { name: "Sync now", exact: true }).click();
await expect(page.locator(".brain-sync [role=status]")).toHaveText("Synced", {
  timeout: 30000,
});
await p2.getByRole("button", { name: "Sync now", exact: true }).click();
await expect(
  p2.getByRole("button", { name: /Engineering ideas Offline draft/ }),
).toBeVisible();
await page.setViewportSize({ width: 390, height: 844 });
await page.getByRole("button", { name: "Light mode" }).click();
await page.screenshot({ path: "/tmp/brain-mobile.png", fullPage: true });
if (
  await page.evaluate(() => globalThis.document.documentElement.scrollWidth > globalThis.innerWidth)
)
  throw Error("Mobile horizontal overflow");
if (errors.length) throw Error(errors.join("\n"));
console.log(
  "PASS registration, Markdown preview, tags, two-device sync, offline edits, mobile layout; no page errors",
);
await browser.close();
