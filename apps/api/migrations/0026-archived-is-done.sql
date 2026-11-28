-- `archived` is `done` now (#193): a link is `new`, then `seen` once opened, then `done`.
--
-- Every archived link becomes done. It keeps its `updated_at`, which is when it was archived (the
-- status change was its last change), so that time is its done time: the touch trigger of
-- 0010-link-updated-at.sql is dropped around the update and created again exactly as it was.
DROP TRIGGER IF EXISTS links_touch_after_update;

UPDATE links SET status = 'done' WHERE status = 'archived';

CREATE TRIGGER links_touch_after_update
AFTER UPDATE OF url, canonical_url, title, status, type, summary, language, source_device_id,
  enriched_at, image_url, author, post ON links BEGIN
  UPDATE links SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE seq = new.seq;
END;

-- The CHECK of `links.status` still names `archived`, because changing it means rebuilding the
-- table (and its FTS index and triggers). The api never writes it: it maps an old client's
-- `archived` to `done` (`Link.LinkStatusInput`). A Worker deployed before this migration may
-- still write it for a moment, so these turn any `archived` into `done` as it is written, and
-- reading a link never meets a status the contracts do not know.
CREATE TRIGGER links_archived_is_done_insert AFTER INSERT ON links
WHEN new.status = 'archived' BEGIN
  UPDATE links SET status = 'done' WHERE seq = new.seq;
END;

CREATE TRIGGER links_archived_is_done_update AFTER UPDATE OF status ON links
WHEN new.status = 'archived' BEGIN
  UPDATE links SET status = 'done' WHERE seq = new.seq;
END;
