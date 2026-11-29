import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { App } from "../App";
import { useStore } from "../store/store";
import { renderMarkdown } from "../domain/markdown";
import {
  api,
  ApiError,
  changeNotes,
  editNote,
  newNote,
  readNotes,
  syncNotes,
  type BrainUser,
  type Note,
} from "./client";
import "./brain.css";
const MarkdownEditor = lazy(() =>
  import("../components/MarkdownEditor").then((m) => ({
    default: m.MarkdownEditor,
  })),
);
const userKey = "brain-user";
const savedUser = (): BrainUser | null => {
  try {
    return JSON.parse(localStorage.getItem(userKey) ?? "null");
  } catch {
    return null;
  }
};
export default function Brain() {
  const [user, setUser] = useState<BrainUser | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [tasks, setTasks] = useState(
    location.hash.startsWith("#/notes")
      ? false
      : !!location.search.includes("code="),
  );
  // Both navigation shells share the existing preference. Only a user click
  // calls setPrefs; resolving system colour scheme never writes preferences.
  const theme = useStore((state) => state.prefs.theme);
  const setPrefs = useStore((state) => state.setPrefs);
  const [systemDark, setSystemDark] = useState(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches,
  );
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemDark(media.matches);
    media.addEventListener('change', update);
    update();
    return () => media.removeEventListener('change', update);
  }, []);
  const dark = theme === 'dark' || (theme === 'system' && systemDark);
  useEffect(() => {
    document.title = "The Tech Shed Brain";
  }, []);
  const accept = useCallback(async (next: BrainUser) => {
    const old = localStorage.getItem("brain-todoist-owner");
    if (old !== next.id) {
      await useStore.getState().disconnect();
      localStorage.setItem("brain-todoist-owner", next.id);
    }
    localStorage.setItem(userKey, JSON.stringify(next));
    setUser(next);
  }, []);
  useEffect(() => {
    let disposed = false;
    void api<BrainUser>("me")
      .then(async (next) => {
        if (!disposed) await accept(next);
      })
      .catch((e) => {
        if (disposed) return;
        if (e instanceof ApiError) {
          localStorage.removeItem(userKey);
          setError("Sign in to open your notes.");
        } else {
          setUser(savedUser());
          setError("Offline — showing notes saved on this device.");
        }
      })
      .finally(() => {
        if (!disposed) setReady(true);
      });
    const changed = (e: StorageEvent) => {
      if (e.key === userKey) location.reload();
    };
    window.addEventListener("storage", changed);
    return () => {
      disposed = true;
      window.removeEventListener("storage", changed);
    };
  }, [accept]);
  const login = async () => {
    setBusy(true);
    setError("");
    try {
      const next = await api<BrainUser>(
        invite ? "register" : "login",
        undefined,
        "POST",
        { email, password, invite },
      );
      await accept(next);
      setPassword("");
      setInvite("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const logout = async () => {
    if (!user) return;
    setBusy(true);
    try {
      await api("logout", user.id, "POST", {});
      await useStore.getState().disconnect();
      localStorage.removeItem(userKey);
      setUser(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!ready) return <div className="brain-auth">Opening Brain…</div>;
  if (!user)
    return (
      <main className="brain-auth">
        <div className="brain-auth-card">
          <span className="brain-eyebrow">THE TECH SHED</span>
          <h1>
            Space to think.
            <br />
            Room to do.
          </h1>
          <p>Brain brings your notes, ideas and next steps together.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void login();
            }}
          >
            <label>
              Email
              <input
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                autoComplete={invite ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={invite ? 12 : 1}
              />
            </label>
            <details>
              <summary>Have an invitation?</summary>
              <label>
                Invitation code
                <input
                  value={invite}
                  onChange={(e) => setInvite(e.target.value.trim())}
                />
              </label>
              <small>
                New accounts need an invitation and a password of at least 12
                characters.
              </small>
            </details>
            <button disabled={busy}>
              {busy ? "Opening…" : invite ? "Create account" : "Sign in"}
            </button>
          </form>
          {error && <p role="alert">{error}</p>}
        </div>
      </main>
    );
  return (
    <div className={`brain-shell ${dark ? "brain-dark" : "brain-light"}`}>
      <header className="brain-top">
        <a
          href="#/notes"
          onClick={() => setTasks(false)}
          className="brain-brand"
        >
          The Tech Shed <strong>Brain</strong>
        </a>
        <nav>
          <button
            aria-pressed={!tasks}
            onClick={() => {
              setTasks(false);
              location.hash = "/notes";
            }}
          >
            Notes
          </button>
          <button
            aria-pressed={tasks}
            onClick={() => {
              setTasks(true);
              if (location.hash.startsWith("#/notes")) location.hash = "/week";
            }}
          >
            Tasks
          </button>
        </nav>
        <button
          onClick={() => {
            setPrefs({ theme: dark ? "light" : "dark" });
          }}
        >
          {dark ? "Light mode" : "Dark mode"}
        </button>
        <button disabled={busy} onClick={() => void logout()}>
          Sign out
        </button>
      </header>
      {error && (
        <div className="brain-banner" role="status">
          {error}
        </div>
      )}
      <div
        className="brain-tasks"
        style={{ display: tasks ? "block" : "none" }}
      >
        <App />
      </div>
      {!tasks && <Notes user={user} onTasks={() => setTasks(true)} />}
    </div>
  );
}
function Notes({ user, onTasks }: { user: BrainUser; onTasks: () => void }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [selected, setSelected] = useState<string | null>(
    location.hash.split("/")[2] ?? null,
  );
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  const [trash, setTrash] = useState(false);
  const [preview, setPreview] = useState(false);
  const [status, setStatus] = useState("Opening notes…");
  const [error, setError] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [project, setProject] = useState("");
  const [due, setDue] = useState("");
  const [priority, setPriority] = useState(1);
  const [creating, setCreating] = useState(false);
  const projects = useStore((s) => s.snapshot.projects);
  const connected = useStore((s) => s.connected && !s.demo);
  const lastSync = useRef(0);
  const syncing = useRef(false);
  const alive = useRef(true);
  const writes = useRef(Promise.resolve());
  const reload = useCallback(async () => {
    const list = await readNotes(user.id);
    if (alive.current) setNotes(list);
  }, [user.id]);
  const sync = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    lastSync.current = Date.now();
    setStatus("Syncing…");
    try {
      await writes.current;
      await syncNotes(user.id);
      const list = await readNotes(user.id);
      if (alive.current) {
        setNotes(list);
        setStatus(
          list.some((n) => n.dirty)
            ? "Saved locally — more changes to sync"
            : "Synced",
        );
      }
    } catch (e) {
      if (alive.current) {
        setStatus("Saved locally — sync paused");
        setError((e as Error).message);
      }
    } finally {
      syncing.current = false;
    }
  }, [user.id]);
  useEffect(() => {
    alive.current = true;
    void reload().then(() => {
      if (alive.current) void sync();
    });
    const focus = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastSync.current > 30000
      )
        void sync();
    };
    window.addEventListener("online", focus);
    window.addEventListener("focus", focus);
    return () => {
      alive.current = false;
      window.removeEventListener("online", focus);
      window.removeEventListener("focus", focus);
    };
  }, [reload, sync]);
  // Edits autosave locally immediately, then a quiet period triggers one sync.
  useEffect(() => {
    if (!notes.some((n) => n.dirty)) return;
    const timer = setTimeout(() => void sync(), 2500);
    return () => clearTimeout(timer);
  }, [notes, sync]);
  const note = notes.find((n) => n.id === selected);
  const save = (next: Note) => {
    setNotes((old) => [...old.filter((n) => n.id !== next.id), next]);
    setStatus("Saving locally…");
    writes.current = writes.current
      .catch(() => {})
      .then(async () => {
        await changeNotes(user.id, (old) => [
          ...old.filter((n) => n.id !== next.id),
          {
            ...next,
            revision: Math.max(
              next.revision,
              old.find((n) => n.id === next.id)?.revision ?? 0,
            ),
          },
        ]);
        if (alive.current) setStatus("Saved locally");
      });
    void writes.current.catch((e) => {
      setStatus("Not saved — keep this tab open");
      setError("Local save failed: " + (e as Error).message);
    });
  };
  const patch = (values: Partial<Note>) => {
    if (note) save(editNote(note, values));
  };
  const add = () => {
    const n = newNote();
    save(n);
    setSelected(n.id);
    location.hash = `/notes/${n.id}`;
  };
  const visible = notes
    .filter(
      (n) =>
        n.deleted === trash &&
        (!tag || n.tags.includes(tag)) &&
        `${n.title}\n${n.body}\n${n.tags.join(" ")}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const tags = [
    ...new Set(notes.filter((n) => !n.deleted).flatMap((n) => n.tags)),
  ].sort();
  const exportNote = () => {
    if (!note) return;
    const blob = new Blob(
      [
        `---\ntitle: ${JSON.stringify(note.title)}\ntags: ${JSON.stringify(note.tags)}\n---\n\n${note.body}`,
      ],
      { type: "text/markdown" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${note.title.replace(/[^a-z0-9 -]/gi, "_") || "note"}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const createTask = async () => {
    if (!note || !taskTitle.trim() || creating) return;
    setCreating(true);
    setError("");
    try {
      await writes.current;
      if (!navigator.onLine)
        throw new Error("Connect to the internet before creating a task.");
      await syncNotes(user.id);
      const intent = await api<{ key: string }>(
        "task-intents",
        user.id,
        "POST",
        { noteId: note.id, title: taskTitle.trim() },
      );
      const id = await useStore
        .getState()
        .createTaskId({
          content: taskTitle.trim(),
          description: `Source note: ${location.origin}/#/notes/${note.id}`,
          ...(project ? { project_id: project } : {}),
          ...(due ? { due: { date: due } } : {}),
          priority,
        });
      if (!id)
        throw new Error("Task could not be created. Your note is unchanged.");
      await api(`task-intents/${intent.key}`, user.id, "PUT", { taskId: id });
      const latest =
        (await readNotes(user.id)).find((n) => n.id === note.id) ?? note;
      save(
        editNote(latest, {
          body:
            latest.body +
            `\n\n- [${taskTitle.trim().replaceAll("[", "").replaceAll("]", "")}](${!/^[0-9a-f-]{36}$/i.test(id) ? "https://app.todoist.com/app/task/" + id : location.origin + "/#/week"}) <!-- todoist-task:${id} -->`,
        }),
      );
      setTaskTitle("");
      setStatus("Task added. Open Tasks to check sync.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreating(false);
    }
  };
  return (
    <main className="brain-workspace">
      <aside className="brain-sidebar">
        <div className="brain-section-title">
          <h1>Your notes</h1>
          <button onClick={add} aria-label="New note">
            ＋
          </button>
        </div>
        <input
          type="search"
          placeholder="Search notes and tags…"
          aria-label="Search notes"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="brain-filters">
          <button aria-pressed={!trash} onClick={() => setTrash(false)}>
            All notes
          </button>
          <button aria-pressed={trash} onClick={() => setTrash(true)}>
            Trash
          </button>
        </div>
        <label>
          Filter by tag
          <select value={tag} onChange={(e) => setTag(e.target.value)}>
            <option value="">All tags</option>
            {tags.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <div className="brain-note-list">
          {visible.map((n) => (
            <button
              className={n.id === selected ? "selected" : ""}
              key={n.id}
              onClick={() => {
                setSelected(n.id);
                location.hash = `/notes/${n.id}`;
                setTaskTitle("");
              }}
            >
              <strong>{n.title || "Untitled note"}</strong>
              <span>
                {n.body.slice(0, 100) || "A fresh page for your thoughts"}
              </span>
              <small>{n.tags.map((t) => "#" + t).join(" ")}</small>
            </button>
          ))}
          {!visible.length && <p>No notes here yet.</p>}
        </div>
        <div className="brain-sync">
          <span role="status">{status}</span>
          <button
            disabled={syncing.current}
            onClick={() => {
              setError("");
              void sync();
            }}
          >
            Sync now
          </button>
          <small>{user.email}</small>
        </div>
      </aside>
      <section className="brain-editor">
        {error && (
          <p className="brain-error" role="alert">
            {error}
          </p>
        )}
        {note ? (
          <>
            <div className="brain-editor-tools">
              <span>{new Date(note.updated_at).toLocaleString()}</span>
              <button onClick={() => setPreview(!preview)}>
                {preview ? "Edit" : "Preview"}
              </button>
              <button onClick={exportNote}>Export</button>
              <button onClick={() => patch({ deleted: !note.deleted })}>
                {note.deleted ? "Restore" : "Move to trash"}
              </button>
            </div>
            <input
              className="brain-note-title"
              aria-label="Note title"
              value={note.title}
              maxLength={300}
              onChange={(e) => patch({ title: e.target.value })}
            />
            <label className="brain-tag-input">
              Tags
              <input
                aria-label="Note tags"
                placeholder="work, ideas, meeting"
                key={note.id + note.tags.join(",")}
                defaultValue={note.tags.join(", ")}
                onBlur={(e) =>
                  patch({
                    tags: [
                      ...new Set(
                        e.target.value
                          .split(",")
                          .map((t) => t.trim())
                          .filter(Boolean),
                      ),
                    ].slice(0, 50),
                  })
                }
              />
            </label>
            {preview ? (
              <article
                className="brain-markdown"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(note.body) }}
              />
            ) : (
              <Suspense fallback={<p>Opening editor…</p>}>
                <MarkdownEditor
                  key={note.id}
                  value={note.body}
                  onChange={(body) => patch({ body })}
                  ariaLabel="Note Markdown"
                  placeholder="Start writing. Markdown and checklists welcome."
                  commitOnBlur={false}
                />
              </Suspense>
            )}
            <details className="brain-task-create">
              <summary>Create a Todoist task from this note</summary>
              {connected ? (
                <>
                  <label>
                    Task title
                    <input
                      value={taskTitle}
                      onChange={(e) => setTaskTitle(e.target.value)}
                      placeholder="What is the next step?"
                    />
                  </label>
                  <div className="brain-checklist">
                    {note.body
                      .split("\n")
                      .filter((l) => /^\s*[-*] \[ \] /.test(l))
                      .map((l, i) => (
                        <button
                          key={i}
                          onClick={() =>
                            setTaskTitle(l.replace(/^\s*[-*] \[ \] /, ""))
                          }
                        >
                          {l.replace(/^\s*[-*] \[ \] /, "")}
                        </button>
                      ))}
                  </div>
                  <label>
                    Project
                    <select
                      value={project}
                      onChange={(e) => setProject(e.target.value)}
                    >
                      <option value="">Inbox</option>
                      {Object.values(projects)
                        .filter((p) => !p.is_deleted)
                        .map((p) => (
                          <option value={p.id} key={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Due date
                    <input
                      type="date"
                      value={due}
                      onChange={(e) => setDue(e.target.value)}
                    />
                  </label>
                  <label>
                    Priority
                    <select
                      value={priority}
                      onChange={(e) => setPriority(Number(e.target.value))}
                    >
                      <option value={1}>Normal</option>
                      <option value={2}>P3</option>
                      <option value={3}>P2</option>
                      <option value={4}>P1</option>
                    </select>
                  </label>
                  <button
                    disabled={creating || !taskTitle.trim()}
                    onClick={() => void createTask()}
                  >
                    {creating ? "Creating…" : "Create task"}
                  </button>
                </>
              ) : (
                <p>
                  <button onClick={onTasks}>Connect Todoist in Tasks</button> to
                  turn your ideas into actions.
                </p>
              )}
            </details>
          </>
        ) : (
          <div className="brain-empty">
            <span>✦</span>
            <h2>A little space for your next big idea.</h2>
            <p>
              Capture a thought, tag a meeting, or turn a checklist into action.
            </p>
            <button onClick={add}>Write your first note</button>
          </div>
        )}
        {user.admin && (
          <details className="brain-admin">
            <summary>Invite someone to Brain</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void api<{ token: string }>("invites", user.id, "POST", {
                  email: inviteEmail,
                })
                  .then((r) => setInviteToken(r.token))
                  .catch((e) => setError(e.message));
              }}
            >
              <input
                aria-label="Invitation email"
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
              <button>Create invitation</button>
            </form>
            {inviteToken && (
              <p>
                Share this single-use code privately. Valid for seven days.
                <br />
                <code>{inviteToken}</code>
              </p>
            )}
          </details>
        )}
      </section>
    </main>
  );
}
