CREATE TABLE IF NOT EXISTS workspace_members (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('viewer','editor')),
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS members_by_workspace ON workspace_members(owner,expires);

CREATE TRIGGER IF NOT EXISTS erase_workspace_data AFTER DELETE ON workspaces BEGIN
  DELETE FROM workspace_members WHERE owner=OLD.id;
  DELETE FROM projects WHERE owner=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS erase_project_data AFTER DELETE ON projects BEGIN
  DELETE FROM receipts WHERE project=OLD.id;
  DELETE FROM history WHERE project=OLD.id;
  DELETE FROM audits WHERE project=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS project_requires_owner BEFORE INSERT ON projects
 WHEN NOT EXISTS (SELECT 1 FROM workspaces WHERE id=NEW.owner)
 BEGIN SELECT RAISE(ABORT,'Unknown workspace'); END;
CREATE TRIGGER IF NOT EXISTS audit_requires_project BEFORE INSERT ON audits
 WHEN NOT EXISTS (SELECT 1 FROM projects WHERE id=NEW.project)
 BEGIN SELECT RAISE(ABORT,'Unknown project'); END;
CREATE TRIGGER IF NOT EXISTS rotate_workspace_access AFTER UPDATE OF key_hash ON workspaces
 WHEN OLD.key_hash<>NEW.key_hash BEGIN
  DELETE FROM workspace_members WHERE owner=OLD.id;
  DELETE FROM sessions WHERE credential IN (SELECT id FROM passkeys WHERE owner=OLD.id);
  DELETE FROM passkeys WHERE owner=OLD.id;
  DELETE FROM challenges WHERE owner=OLD.id;
END;
CREATE TABLE IF NOT EXISTS drafts (
  project TEXT PRIMARY KEY, revision INTEGER NOT NULL,
  config TEXT NOT NULL, updated INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS discard_draft AFTER DELETE ON projects BEGIN
  DELETE FROM drafts WHERE project=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS published_draft AFTER UPDATE ON projects WHEN NEW.config=(SELECT config FROM drafts WHERE project=NEW.id) BEGIN
  DELETE FROM drafts WHERE project=NEW.id;
END;
