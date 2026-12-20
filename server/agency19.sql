-- Apply after agency17.sql. Additive and safe to repeat. Every row belongs to the issuing account.
-- Client = an existing agency folder. Brand belongs to one client. Site belongs to one brand per issuer.
CREATE TABLE IF NOT EXISTS agency_brands (
 id TEXT PRIMARY KEY, issuer TEXT NOT NULL, folder TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE,
 theme TEXT, position TEXT, created INTEGER NOT NULL,
 UNIQUE(issuer,folder,name)
);
CREATE TABLE IF NOT EXISTS agency_brand_sites (
 issuer TEXT NOT NULL, project TEXT NOT NULL, brand TEXT NOT NULL, grant_id TEXT,
 PRIMARY KEY(issuer,project)
);
CREATE INDEX IF NOT EXISTS agency_brand_sites_brand ON agency_brand_sites(brand);
-- Read-only client capability. Only the digest is stored. Scope is rechecked on every use.
CREATE TABLE IF NOT EXISTS agency_access (
 id TEXT PRIMARY KEY, issuer TEXT NOT NULL, folder TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
 label TEXT NOT NULL, host TEXT, expires INTEGER NOT NULL, created INTEGER NOT NULL, last_used INTEGER
);
CREATE INDEX IF NOT EXISTS agency_access_issuer ON agency_access(issuer,created);
-- Reminders for unsigned review links. Messages never contain the private URL.
CREATE TABLE IF NOT EXISTS agency_reminders (
 link TEXT PRIMARY KEY, issuer TEXT NOT NULL, every_days INTEGER NOT NULL,
 due INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS agency_reminders_due ON agency_reminders(due);
CREATE TABLE IF NOT EXISTS agency_whitelabel (
 issuer TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, footer TEXT,
 hide_vendor INTEGER NOT NULL DEFAULT 0
);

CREATE TRIGGER IF NOT EXISTS agency19_unfile AFTER DELETE ON agency_folders BEGIN
 DELETE FROM agency_brands WHERE folder=OLD.id;
 DELETE FROM agency_access WHERE folder=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency19_unbrand AFTER DELETE ON agency_brands BEGIN
 DELETE FROM agency_brand_sites WHERE brand=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency19_forget_grant AFTER DELETE ON enterprise_grants BEGIN
 DELETE FROM agency_brand_sites WHERE grant_id=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency19_forget_site AFTER DELETE ON projects BEGIN
 DELETE FROM agency_brand_sites WHERE project=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency19_reminder_done AFTER DELETE ON agency_links BEGIN
 DELETE FROM agency_reminders WHERE link=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency19_reminder_signed AFTER UPDATE OF used ON agency_links
 WHEN NEW.used IS NOT NULL BEGIN
 DELETE FROM agency_reminders WHERE link=NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS agency19_forget_workspace AFTER DELETE ON workspaces BEGIN
 DELETE FROM agency_brand_sites WHERE issuer=OLD.id;
 DELETE FROM agency_brands WHERE issuer=OLD.id;
 DELETE FROM agency_access WHERE issuer=OLD.id;
 DELETE FROM agency_reminders WHERE issuer=OLD.id;
 DELETE FROM agency_whitelabel WHERE issuer=OLD.id;
END;
-- Rotating the account key ends every outstanding client capability.
CREATE TRIGGER IF NOT EXISTS agency19_rotate AFTER UPDATE OF key_hash ON workspaces
 WHEN NEW.key_hash<>OLD.key_hash BEGIN
 DELETE FROM agency_access WHERE issuer=OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS agency19_move AFTER UPDATE OF folder ON agency_clients WHEN OLD.folder <> NEW.folder BEGIN
 DELETE FROM agency_brand_sites WHERE issuer=OLD.issuer AND project IN
  (SELECT id FROM projects WHERE owner=OLD.workspace);
END;

CREATE TRIGGER IF NOT EXISTS agency19_detach AFTER DELETE ON agency_clients BEGIN
 DELETE FROM agency_brand_sites WHERE issuer=OLD.issuer AND project IN
  (SELECT id FROM projects WHERE owner=OLD.workspace);
END;
