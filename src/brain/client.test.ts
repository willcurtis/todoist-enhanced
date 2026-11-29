import { describe, it, expect } from "vitest";
import { acknowledge, editNote, newNote, preserveConflict } from "./client";
describe("Brain sync reconciliation", () => {
  it("does not replace edits typed while an upload is in flight", () => {
    const sent = newNote("Meeting", "old");
    const newer = editNote(sent, { body: "typed during upload" });
    const [result] = acknowledge([newer], sent, { ...sent, revision: 1 });
    expect(result.body).toBe("typed during upload");
    expect(result.dirty).toBe(true);
    expect(result.revision).toBe(1);
  });
  it("acknowledges the exact mutation without reuploading", () => {
    const sent = newNote();
    expect(acknowledge([sent], sent, { ...sent, revision: 1 })[0].dirty).toBe(
      false,
    );
  });
  it("preserves both devices edits and gives the conflict copy a new identity", () => {
    const sent = newNote("Meeting", "local");
    const remote = { ...sent, body: "other device", revision: 2 };
    const results = preserveConflict([sent], sent, remote);
    expect(results).toHaveLength(2);
    expect(results[0].body).toBe("other device");
    expect(results[1].body).toBe("local");
    expect(results[1].id).not.toBe(sent.id);
    expect(results[1].dirty).toBe(true);
  });
  it("recovers a locally deleted note when deletion conflicts", () => {
    const sent = { ...newNote("Keep me", "important"), deleted: true };
    const result = preserveConflict([sent], sent, {
      ...sent,
      deleted: false,
      revision: 4,
    });
    expect(result[1].deleted).toBe(false);
  });
});

it("honours server Retry-After without repeating network requests", async () => {
  const { vi } = await import("vitest");
  vi.resetModules();
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ error: "Slow down" }), {
        status: 429,
        headers: { "Retry-After": "60", "Content-Type": "application/json" },
      }),
    );
  vi.stubGlobal("fetch", fetcher);
  try {
    const { api } = await import("./client");
    await expect(api("notes", "user")).rejects.toThrow("Slow down");
    await expect(api("notes", "user")).rejects.toThrow(
      "Server asked us to pause",
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
