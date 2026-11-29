-- Spaces (#195): the group of tabs the user named in their browser (a Zen workspace, a tab group)
-- that a link was last saved from, and that an open tab is in.
--
-- `space` is the name as it was last saved and `space_color` its color (a tab group color, or
-- NULL). `space_key` is the name lowercased by the api (`toLowerCase`, so it folds any script,
-- which SQLite's NOCASE does not): two names with the same key are one space. All three are NULL
-- for a link saved from no space.
ALTER TABLE links ADD COLUMN space TEXT;
ALTER TABLE links ADD COLUMN space_key TEXT;
ALTER TABLE links ADD COLUMN space_color TEXT;

-- The Inbox's space filter and the list of spaces read the user's links by key.
CREATE INDEX links_user_space_key_idx ON links (user_id, space_key);

-- A link that moves to another space changed: the live stream and `updatedSince` see it. The
-- touch trigger of 0010-link-updated-at.sql lists its columns, so the space gets its own.
CREATE TRIGGER links_touch_after_space_update AFTER UPDATE OF space, space_color ON links BEGIN
  UPDATE links SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE seq = new.seq;
END;

ALTER TABLE open_tabs ADD COLUMN space_name TEXT;
ALTER TABLE open_tabs ADD COLUMN space_color TEXT;
