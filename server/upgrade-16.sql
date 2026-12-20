-- Portal capabilities and scheduled deliveries. Tokens are stored only as digests.
CREATE TABLE IF NOT EXISTS agency_links (
 id TEXT PRIMARY KEY, issuer TEXT NOT NULL, grant_id TEXT, project TEXT,
 kind TEXT NOT NULL CHECK(kind IN ('invite','review','report','schedule')),
 token_hash TEXT UNIQUE, review_id TEXT, brand TEXT NOT NULL, client TEXT NOT NULL,
 color TEXT NOT NULL, role TEXT, expires INTEGER, used INTEGER, accepted_by TEXT,
 recipient TEXT, interval_days INTEGER, due INTEGER, delivery TEXT, created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS agency_issuer ON agency_links(issuer,created);
CREATE INDEX IF NOT EXISTS agency_due ON agency_links(due) WHERE due IS NOT NULL;
CREATE INDEX IF NOT EXISTS agency_project ON agency_links(project);
CREATE INDEX IF NOT EXISTS agency_grant ON agency_links(grant_id);

CREATE TRIGGER IF NOT EXISTS agency_revoke AFTER DELETE ON enterprise_grants BEGIN
 DELETE FROM agency_links WHERE grant_id=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency_remove_site AFTER DELETE ON projects BEGIN
 DELETE FROM agency_links WHERE project=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency_remove_workspace AFTER DELETE ON workspaces BEGIN
 DELETE FROM agency_links WHERE issuer=OLD.id OR accepted_by=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency_rotate AFTER UPDATE OF key_hash ON workspaces
 WHEN OLD.key_hash<>NEW.key_hash BEGIN
 DELETE FROM agency_links WHERE issuer=OLD.id OR accepted_by=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency_withdraw AFTER DELETE ON proposals BEGIN
 DELETE FROM agency_links WHERE project=OLD.project AND kind='review';
END;
CREATE TRIGGER IF NOT EXISTS agency_invited AFTER UPDATE OF accepted_by ON agency_links
 WHEN NEW.kind='invite' AND OLD.accepted_by IS NULL AND NEW.accepted_by IS NOT NULL BEGIN
 INSERT INTO enterprise_grants(id,owner,kind,label,principal,role,project,scopes)
 VALUES(NEW.id,NEW.accepted_by,'account',NEW.client,NEW.issuer,NEW.role,NULL,'[]');
 INSERT INTO admin_events(owner,actor,action,created,status)
 VALUES(NEW.accepted_by,'account:'||NEW.accepted_by,'Accept agency invitation '||NEW.id,NEW.used,201);
END;
CREATE TRIGGER IF NOT EXISTS agency_reviewed AFTER UPDATE OF used ON agency_links
 WHEN NEW.kind='review' AND OLD.used IS NULL AND NEW.used IS NOT NULL BEGIN
 INSERT INTO admin_events(owner,actor,action,created,status)
 SELECT owner,'portal:'||NEW.id,'Client sign-off '||NEW.review_id,NEW.used,200 FROM projects WHERE id=NEW.project;
END;

-- Independent of link deletion. Never retain an address or message in quota records.
CREATE TABLE IF NOT EXISTS agency_mail_counts (
 issuer TEXT PRIMARY KEY, bucket INTEGER NOT NULL, sent INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS agency_mail_limit BEFORE INSERT ON agency_links
 WHEN NEW.recipient IS NOT NULL AND EXISTS(
 SELECT 1 FROM agency_mail_counts WHERE issuer=NEW.issuer AND bucket=NEW.created/86400000 AND sent>=25)
 BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS agency_mail_count AFTER INSERT ON agency_links
 WHEN NEW.recipient IS NOT NULL BEGIN
 INSERT INTO agency_mail_counts VALUES(NEW.issuer,NEW.created/86400000,1)
 ON CONFLICT(issuer) DO UPDATE SET bucket=excluded.bucket,
 sent=CASE WHEN bucket=excluded.bucket THEN sent+1 ELSE 1 END;
END;
CREATE TRIGGER IF NOT EXISTS agency_mail_cleanup AFTER DELETE ON workspaces BEGIN
 DELETE FROM agency_mail_counts WHERE issuer=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency_end_invitation AFTER DELETE ON enterprise_grants BEGIN
 DELETE FROM agency_links WHERE kind='invite' AND id=OLD.id;
END;
