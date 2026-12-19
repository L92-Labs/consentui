-- An operator reserves the recovery key, project, site and scoped grant.
-- Redeeming the reservation is one atomic statement, including cleanup.
CREATE TABLE IF NOT EXISTS agent_enrollments (
 agent_hash TEXT PRIMARY KEY, owner_hash TEXT UNIQUE NOT NULL,
 workspace TEXT UNIQUE NOT NULL, project TEXT UNIQUE NOT NULL,
 grant_id TEXT UNIQUE NOT NULL, site TEXT NOT NULL, expires INTEGER NOT NULL,
 config TEXT
);
CREATE TRIGGER IF NOT EXISTS agent_enroll AFTER UPDATE OF config ON agent_enrollments
 WHEN OLD.config IS NULL AND NEW.config IS NOT NULL BEGIN
 INSERT INTO workspaces(key_hash,id) VALUES(NEW.owner_hash,NEW.workspace);
 INSERT INTO projects(id,owner,revision,config) VALUES(NEW.project,NEW.workspace,1,NEW.config);
 INSERT INTO enterprise_grants(id,owner,kind,label,principal,role,project,scopes)
 VALUES(NEW.grant_id,NEW.workspace,'api','ConsentUI MCP',NEW.agent_hash,'editor',NEW.project,'["config:read","draft:write"]');
 INSERT INTO admin_events(owner,actor,action,created,status)
 VALUES(NEW.workspace,'api:' || NEW.grant_id,'POST /api/agent/enroll',unixepoch()*1000,201);
 DELETE FROM agent_enrollments WHERE agent_hash=NEW.agent_hash;
END;

-- Anonymous aggregate counters. No event rows, IPs, visitor IDs or joins to receipts.
CREATE TABLE IF NOT EXISTS notice_counts(
 project TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, shown INTEGER NOT NULL, answered INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS clear_notice_counts AFTER DELETE ON projects BEGIN
 DELETE FROM notice_counts WHERE project=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS reset_notice_counts AFTER UPDATE ON projects BEGIN
 DELETE FROM notice_counts WHERE project=OLD.id;
END;

-- Global public news and synthetic demo checks. No visitor or workspace data.
CREATE TABLE IF NOT EXISTS service_reports(
 name TEXT PRIMARY KEY, attempted INTEGER NOT NULL, updated INTEGER, payload TEXT
);
