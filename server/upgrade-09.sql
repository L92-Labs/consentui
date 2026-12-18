CREATE UNIQUE INDEX IF NOT EXISTS decision_ids ON receipts(project,json_extract(payload,'$.id'));
CREATE TABLE IF NOT EXISTS audits (
 seq INTEGER PRIMARY KEY,
 project TEXT NOT NULL,
 revision INTEGER NOT NULL,
 created INTEGER NOT NULL,
 report TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS project_audits ON audits(project,revision,seq);
CREATE TRIGGER IF NOT EXISTS trim_audits AFTER INSERT ON audits BEGIN
 DELETE FROM audits WHERE project=NEW.project AND seq < (
 SELECT seq FROM audits WHERE project=NEW.project ORDER BY seq DESC LIMIT 29,1
 );
END;
