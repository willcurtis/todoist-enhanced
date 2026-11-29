import { openDB } from "idb";
export interface BrainUser {
  id: string;
  email: string;
  admin: boolean;
}
export interface Note {
  id: string;
  title: string;
  body: string;
  tags: string[];
  deleted: boolean;
  revision: number;
  mutation: string;
  updated_at: string;
  dirty?: boolean;
}
export class ApiError extends Error {
  constructor(
    public status: number,
    public data: { error?: string; current?: Note },
  ) {
    super(data.error ?? "Request failed");
  }
}
let retryUntil = 0;
export async function api<T>(
  path: string,
  user?: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  if (Date.now() < retryUntil)
    throw new Error("Server asked us to pause. Please try syncing later.");
  const response = await fetch(`/api/${path}`, {
    method,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(user ? { "X-Brain-User": user } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response
    .json()
    .catch(() => ({ error: "Server unavailable" }));
  if (response.status === 429 || response.status === 503) {
    const value = response.headers.get("Retry-After") ?? "60";
    const seconds = Number(value);
    retryUntil = Number.isFinite(seconds)
      ? Date.now() + Math.max(1, seconds) * 1000
      : Math.max(Date.now() + 1000, Date.parse(value) || Date.now() + 60000);
  }
  if (!response.ok) throw new ApiError(response.status, data);
  return data as T;
}
const db = () =>
  openDB("techshed-brain", 1, {
    upgrade(db) {
      db.createObjectStore("accounts");
    },
  });
export async function readNotes(user: string): Promise<Note[]> {
  return (await (await db()).get("accounts", user)) ?? [];
}
export async function changeNotes(
  user: string,
  update: (notes: Note[]) => Note[],
): Promise<Note[]> {
  const connection = await db();
  const tx = connection.transaction("accounts", "readwrite");
  const next = update((await tx.store.get(user)) ?? []);
  await tx.store.put(next, user);
  await tx.done;
  return next;
}
export const newNote = (title = "Untitled note", body = ""): Note => ({
  id: crypto.randomUUID(),
  title,
  body,
  tags: [],
  deleted: false,
  revision: 0,
  mutation: crypto.randomUUID(),
  updated_at: new Date().toISOString(),
  dirty: true,
});
export function editNote(note: Note, patch: Partial<Note>): Note {
  return {
    ...note,
    ...patch,
    dirty: true,
    mutation: crypto.randomUUID(),
    updated_at: new Date().toISOString(),
  };
}
export function acknowledge(notes: Note[], sent: Note, saved: Note): Note[] {
  return notes.map((n) =>
    n.id !== sent.id
      ? n
      : n.mutation === sent.mutation
        ? { ...saved, dirty: false }
        : { ...n, revision: saved.revision },
  );
}
export function preserveConflict(
  notes: Note[],
  sent: Note,
  remote?: Note,
): Note[] {
  const local = notes.find((n) => n.id === sent.id);
  if (!local) return notes;
  const copy = {
    ...newNote(`${local.title} (conflict copy)`, local.body),
    tags: local.tags,
    deleted: false,
  };
  return [
    ...notes.filter((n) => n.id !== sent.id),
    ...(remote ? [{ ...remote, dirty: false }] : []),
    copy,
  ];
}
const active = new Map<string, Promise<void>>();
export function syncNotes(user: string): Promise<void> {
  const existing = active.get(user);
  if (existing) return existing;
  const run = async () => {
    // No timer retries. One bounded upload batch followed by at most 50 read pages.
    const pending = (await readNotes(user))
      .filter((n) => n.dirty)
      .slice(0, 100);
    for (const note of pending) {
      try {
        const saved = await api<Note>(`notes/${note.id}`, user, "PUT", note);
        await changeNotes(user, (notes) => acknowledge(notes, note, saved));
      } catch (error) {
        if (error instanceof ApiError && error.status === 409)
          await changeNotes(user, (notes) =>
            preserveConflict(notes, note, error.data.current),
          );
        else throw error;
      }
    }
    const remote: Note[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 50; page++) {
      const result: { notes: Note[]; next: string | null } = await api(
        `notes${cursor ? "?after=" + cursor : ""}`,
        user,
      );
      remote.push(...result.notes);
      cursor = result.next;
      if (!cursor) break;
    }
    if (cursor)
      throw new Error(
        "Sync limit reached. Export your notes and contact the administrator.",
      );
    await changeNotes(user, (local) => {
      const merged = new Map(local.map((n) => [n.id, n]));
      for (const n of remote) {
        const old = merged.get(n.id);
        if (!old?.dirty) merged.set(n.id, { ...n, dirty: false });
      }
      return [...merged.values()];
    });
  };
  const promise = (async () => {
    if (navigator.locks)
      await navigator.locks.request(`brain-sync:${user}`, run);
    else await run();
  })().finally(() => active.delete(user));
  active.set(user, promise);
  return promise;
}
