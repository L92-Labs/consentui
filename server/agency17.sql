-- Apply after upgrade-16.sql. All agency metadata belongs to the issuing account.
CREATE TABLE IF NOT EXISTS agency_folders (
 id TEXT PRIMARY KEY, issuer TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE,
 UNIQUE(issuer,name)
);
CREATE TABLE IF NOT EXISTS agency_clients (
 issuer TEXT NOT NULL, workspace TEXT NOT NULL, grant_id TEXT, folder TEXT NOT NULL,
 PRIMARY KEY(issuer,workspace)
);
CREATE TABLE IF NOT EXISTS agency_kits (
 id TEXT PRIMARY KEY, issuer TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE,
 brand TEXT NOT NULL, color TEXT NOT NULL, theme TEXT NOT NULL, position TEXT NOT NULL,
 UNIQUE(issuer,name)
);
CREATE TABLE IF NOT EXISTS agency_domains (
 issuer TEXT PRIMARY KEY, host TEXT NOT NULL, challenge TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS agency_unfile AFTER DELETE ON agency_folders BEGIN
 DELETE FROM agency_clients WHERE folder=OLD.id;
END;

-- Keep version history after a proposal is superseded. Capabilities never read other links.
CREATE TABLE IF NOT EXISTS agency_feedback (
 seq INTEGER PRIMARY KEY AUTOINCREMENT, issuer TEXT NOT NULL, grant_id TEXT,
 project TEXT NOT NULL, link TEXT NOT NULL, client TEXT NOT NULL,
 review_id TEXT NOT NULL, revision INTEGER NOT NULL, section TEXT NOT NULL,
 message TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS agency_feedback_link ON agency_feedback(link,seq);
CREATE INDEX IF NOT EXISTS agency_feedback_project ON agency_feedback(project,seq);
CREATE INDEX IF NOT EXISTS agency_feedback_issuer ON agency_feedback(issuer,seq);
CREATE TRIGGER IF NOT EXISTS agency_signoff_history AFTER UPDATE OF used ON agency_links
 WHEN NEW.kind='review' AND OLD.used IS NULL AND NEW.used IS NOT NULL BEGIN
 INSERT INTO agency_feedback(issuer,grant_id,project,link,client,review_id,revision,section,message,created)
 SELECT NEW.issuer,NEW.grant_id,NEW.project,NEW.id,NEW.client,NEW.review_id,revision,'Sign-off','Approved',NEW.used
 FROM proposals WHERE project=NEW.project AND review_id=NEW.review_id;
END;

-- Batch insert, draft creation and membership tracking share a single statement.
CREATE TABLE IF NOT EXISTS agency_batches (
 id TEXT PRIMARY KEY, issuer TEXT NOT NULL, created INTEGER NOT NULL,
 sites TEXT NOT NULL, theme TEXT NOT NULL, position TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS agency_batches_issuer ON agency_batches(issuer,created);
CREATE TABLE IF NOT EXISTS agency_batch_items (
 project TEXT PRIMARY KEY, batch TEXT NOT NULL, grant_id TEXT
);
CREATE INDEX IF NOT EXISTS agency_items_batch ON agency_batch_items(batch);
CREATE TRIGGER IF NOT EXISTS agency_stage AFTER INSERT ON agency_batches BEGIN
 INSERT INTO drafts(project,revision,config,updated)
 SELECT p.id,p.revision,json_set(p.config,'$.theme',NEW.theme,'$.position',NEW.position),NEW.created
 FROM projects p JOIN json_each(NEW.sites) s ON p.id=json_extract(s.value,'$.id');
 INSERT INTO agency_batch_items(project,batch,grant_id)
 SELECT p.id,NEW.id,g.id FROM projects p JOIN json_each(NEW.sites) s ON p.id=json_extract(s.value,'$.id')
 LEFT JOIN enterprise_grants g ON g.owner=p.owner AND g.principal=NEW.issuer AND g.kind='account';
END;
-- Any intervening write forfeits rollback, even a same-millisecond edit with identical data.
CREATE TRIGGER IF NOT EXISTS agency_draft_edited AFTER UPDATE ON drafts BEGIN
 DELETE FROM agency_batch_items WHERE project=OLD.project;
END;
CREATE TRIGGER IF NOT EXISTS agency_draft_removed AFTER DELETE ON drafts BEGIN
 DELETE FROM agency_batch_items WHERE project=OLD.project;
END;
CREATE TRIGGER IF NOT EXISTS agency_draft_submitted AFTER INSERT ON proposals BEGIN
 DELETE FROM agency_batch_items WHERE project=NEW.project;
END;
CREATE TRIGGER IF NOT EXISTS agency_batch_empty AFTER DELETE ON agency_batch_items BEGIN
 DELETE FROM agency_batches WHERE id=OLD.batch AND NOT EXISTS(
 SELECT 1 FROM agency_batch_items WHERE batch=OLD.batch);
END;

-- Retain the original due time across bounded retries and interrupted claims.
CREATE TABLE IF NOT EXISTS agency_delivery (
 link TEXT PRIMARY KEY, cycle INTEGER NOT NULL, attempt INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS agency_claim AFTER UPDATE OF due ON agency_links
 WHEN NEW.delivery='pending' BEGIN
 INSERT INTO agency_delivery(link,cycle,attempt) VALUES(NEW.id,OLD.due,1)
 ON CONFLICT(link) DO UPDATE SET attempt=attempt+1;
END;
CREATE TRIGGER IF NOT EXISTS agency_finish AFTER UPDATE OF due ON agency_links
 WHEN NEW.delivery IN ('accepted','failed','paused') BEGIN
 DELETE FROM agency_delivery WHERE link=NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS agency_cancel AFTER DELETE ON agency_links BEGIN
 DELETE FROM agency_delivery WHERE link=OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS agency_forget_grant AFTER DELETE ON enterprise_grants BEGIN
 DELETE FROM agency_clients WHERE grant_id=OLD.id;
 DELETE FROM agency_batch_items WHERE grant_id=OLD.id;
 DELETE FROM agency_feedback WHERE grant_id=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency_forget_site AFTER DELETE ON projects BEGIN
 DELETE FROM agency_feedback WHERE project=OLD.id;
 DELETE FROM agency_batch_items WHERE project=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency_revision_changed AFTER UPDATE OF revision ON projects
 WHEN NEW.revision<>OLD.revision BEGIN
 DELETE FROM agency_batch_items WHERE project=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency_forget_workspace AFTER DELETE ON workspaces BEGIN
 DELETE FROM agency_folders WHERE issuer=OLD.id;
 DELETE FROM agency_clients WHERE issuer=OLD.id OR workspace=OLD.id;
 DELETE FROM agency_kits WHERE issuer=OLD.id;
 DELETE FROM agency_domains WHERE issuer=OLD.id;
 DELETE FROM agency_feedback WHERE issuer=OLD.id;
 DELETE FROM agency_batch_items WHERE batch IN (SELECT id FROM agency_batches WHERE issuer=OLD.id);
 DELETE FROM agency_batches WHERE issuer=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS agency_reset_host AFTER UPDATE OF key_hash ON workspaces
 WHEN NEW.key_hash<>OLD.key_hash BEGIN
 DELETE FROM agency_domains WHERE issuer=OLD.id;
END;
