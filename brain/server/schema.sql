CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY, email text UNIQUE NOT NULL, password text NOT NULL,
 admin boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS invites (
 hash text PRIMARY KEY, email text UNIQUE NOT NULL, admin boolean NOT NULL DEFAULT false,
 expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days'
);
CREATE TABLE IF NOT EXISTS sessions (
 hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days'
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS notes (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, id uuid NOT NULL,
 title text NOT NULL, body text NOT NULL, tags jsonb NOT NULL DEFAULT '[]',
 deleted boolean NOT NULL DEFAULT false, revision integer NOT NULL DEFAULT 1,
 mutation uuid NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,id)
);
CREATE TABLE IF NOT EXISTS revisions (
 user_id uuid NOT NULL, note_id uuid NOT NULL, revision integer NOT NULL,
 document jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,note_id,revision),
 FOREIGN KEY(user_id,note_id) REFERENCES notes(user_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS task_intents (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, key text NOT NULL,
 note_id uuid NOT NULL, title text NOT NULL, task_id text,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,key)
);
