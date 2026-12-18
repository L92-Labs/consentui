CREATE TABLE IF NOT EXISTS enterprise_grants (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('account','api','sso')), label TEXT NOT NULL,
 principal TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('editor','viewer')),
 project TEXT, scopes TEXT NOT NULL, UNIQUE(owner,kind,principal)
);
CREATE UNIQUE INDEX IF NOT EXISTS enterprise_api_tokens ON enterprise_grants(principal) WHERE kind='api';
CREATE TABLE IF NOT EXISTS gateway_sessions (
 token_hash TEXT PRIMARY KEY, grant_id TEXT NOT NULL REFERENCES enterprise_grants(id) ON DELETE CASCADE, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS organization_links (
 workspace TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
 organization TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, label TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_controls (
 project TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
 approvals INTEGER NOT NULL DEFAULT 0, parent TEXT
);
CREATE TABLE IF NOT EXISTS proposals (
 project TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, revision INTEGER NOT NULL,
 config TEXT NOT NULL, author TEXT NOT NULL, submitted INTEGER NOT NULL, review_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_events (
 seq INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, created INTEGER NOT NULL, status INTEGER
);
CREATE INDEX IF NOT EXISTS admin_event_owner ON admin_events(owner,seq);
CREATE TRIGGER IF NOT EXISTS enterprise_workspace_cleanup AFTER DELETE ON workspaces BEGIN
 DELETE FROM enterprise_grants WHERE owner=OLD.id OR (kind='account' AND principal=OLD.id);
 DELETE FROM organization_links WHERE organization=OLD.id OR workspace=OLD.id;
 DELETE FROM admin_events WHERE owner=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS enterprise_rotate AFTER UPDATE OF key_hash ON workspaces WHEN OLD.key_hash<>NEW.key_hash BEGIN
 DELETE FROM enterprise_grants WHERE owner=OLD.id;
 DELETE FROM organization_links WHERE organization=OLD.id OR workspace=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS enterprise_revoke AFTER DELETE ON enterprise_grants BEGIN
 DELETE FROM gateway_sessions WHERE grant_id=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS enterprise_project_cleanup AFTER DELETE ON projects BEGIN
 DELETE FROM enterprise_grants WHERE project=OLD.id;
 DELETE FROM proposals WHERE project=OLD.id;
 DELETE FROM project_controls WHERE project=OLD.id;
 UPDATE project_controls SET parent=NULL WHERE parent=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS enterprise_publish AFTER UPDATE ON projects BEGIN
 DELETE FROM proposals WHERE project=NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS enterprise_edit_draft AFTER UPDATE ON drafts BEGIN
 DELETE FROM proposals WHERE project=NEW.project;
END;
CREATE TRIGGER IF NOT EXISTS enterprise_drop_draft AFTER DELETE ON drafts BEGIN
 DELETE FROM proposals WHERE project=OLD.project;
END;
CREATE TRIGGER IF NOT EXISTS enterprise_disable_review AFTER UPDATE OF approvals ON project_controls
 WHEN OLD.approvals=1 AND NEW.approvals=0 BEGIN
 DELETE FROM proposals WHERE project=NEW.project;
END;
