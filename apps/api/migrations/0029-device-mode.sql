-- Device mode (#196): what Stash may do in a device's browser. `view` reports tabs and spaces and
-- is never changed by Stash (no commands); `control` lets Stash close its tabs and open saved
-- links in their spaces. A device registered from now on starts as `view`, so the column's
-- default is `view`; every device that already exists keeps working as before, as `control`.
ALTER TABLE devices ADD COLUMN mode TEXT NOT NULL DEFAULT 'view' CHECK (mode IN ('view', 'control'));

UPDATE devices SET mode = 'control';
