-- GitHub sign-in is gone (#199): a user signs in with a passkey or Google only.
--
-- Before anything is changed, this file stops if a member would be left with no way in: one
-- whose only sign-in is a GitHub account. The insert into `sign_in_guard` then fails its CHECK,
-- the file stops at that first write, before anything is deleted, and the deploy stops. At most
-- an empty `sign_in_guard` table is left behind, which `IF NOT EXISTS` takes up on the next run.
-- Link Google or add a passkey for that member, then deploy again.
--
-- The owner is never stranded: their GitHub login had no row (the deploy's allowlist named it),
-- and while the owner has neither a Google account nor a passkey, their first Google sign-in with
-- the address in `OWNER_EMAIL` becomes theirs.
CREATE TABLE IF NOT EXISTS sign_in_guard (
  stranded_members INTEGER NOT NULL CHECK (stranded_members = 0)
);

INSERT INTO sign_in_guard (stranded_members)
  SELECT COUNT(*) FROM users u
  WHERE EXISTS (SELECT 1 FROM user_identities i WHERE i.user_id = u.id AND i.provider = 'github')
    AND NOT EXISTS (
      SELECT 1 FROM user_identities i WHERE i.user_id = u.id AND i.provider <> 'github'
    )
    AND NOT EXISTS (SELECT 1 FROM passkeys p WHERE p.user_id = u.id);

DROP TABLE sign_in_guard;

-- Every user with a GitHub account has another way in now, so the accounts go.
DELETE FROM user_identities WHERE provider = 'github';

-- `sessions` loses `github_login`, and `method` no longer allows `github`. A CHECK can only change
-- by rebuilding the table. Nothing references `sessions`, so dropping the old one cascades
-- nowhere. GitHub sessions are not copied: their users sign in again with a passkey or Google.
-- `user_id` is now NOT NULL in the table itself, which replaces 0017's two triggers (they go with
-- the old table).
CREATE TABLE IF NOT EXISTS sessions_v2 (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN ('passkey', 'google')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT NOT NULL
);

INSERT OR IGNORE INTO sessions_v2 (id, user_id, method, created_at, expires_at)
  SELECT id, user_id, method, created_at, expires_at FROM sessions
  WHERE method IN ('passkey', 'google') AND user_id IS NOT NULL;

DROP TABLE sessions;

ALTER TABLE sessions_v2 RENAME TO sessions;

CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
