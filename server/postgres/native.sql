-- Installed in one transaction, with search_path set by database.mjs.
CREATE SCHEMA consentui_native;
CREATE TABLE workspaces (
  key_hash text PRIMARY KEY,
  id text UNIQUE NOT NULL,
  singleton boolean UNIQUE NOT NULL DEFAULT true CHECK (singleton),
  schema_version integer NOT NULL,
  signing_check text NOT NULL
);

-- Preserve exact config and payload strings for notice hashes and signatures.
CREATE TABLE projects (
  id text PRIMARY KEY,
  owner text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  config text NOT NULL,
  rowid bigint GENERATED ALWAYS AS IDENTITY UNIQUE
);
CREATE TABLE history (
  project text REFERENCES projects(id) ON DELETE CASCADE,
  revision integer,
  config text NOT NULL,
  published date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  PRIMARY KEY (project,revision)
);
CREATE TABLE drafts (
  project text PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  config text NOT NULL,
  updated bigint NOT NULL
);
CREATE TABLE project_controls (
  project text PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  approvals integer NOT NULL DEFAULT 0 CHECK (approvals IN (0,1))
);
CREATE TABLE receipts (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project text NOT NULL,
  payload text NOT NULL,
  signature text NOT NULL,
  created bigint NOT NULL,
  decision text GENERATED ALWAYS AS (payload::json ->> 'id') STORED NOT NULL,
  revision integer GENERATED ALWAYS AS ((payload::json ->> 'revision')::integer) STORED NOT NULL,
  FOREIGN KEY (project,revision) REFERENCES history(project,revision) ON DELETE CASCADE,
  UNIQUE (project,decision),
  CHECK (project = payload::json ->> 'project' AND created = (payload::json ->> 'created')::bigint)
);
CREATE INDEX logs ON receipts(project,seq);
CREATE INDEX retention ON receipts(project,created);
CREATE TABLE notice_counts (
  project text PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  shown bigint NOT NULL,
  answered bigint NOT NULL
);
CREATE TABLE variant_counts (
  project text REFERENCES projects(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  variant text CHECK (variant IN ('panel','bar')),
  shown bigint NOT NULL,
  answered bigint NOT NULL,
  granted bigint NOT NULL,
  refused bigint NOT NULL,
  PRIMARY KEY (project,variant),
  CHECK (granted+refused=answered)
);
CREATE TABLE admin_events (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor text NOT NULL,
  action text NOT NULL,
  created bigint NOT NULL,
  status integer
);
CREATE INDEX admin_event_owner ON admin_events(owner,seq);
CREATE TABLE audits (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project text NOT NULL,
  revision integer NOT NULL,
  created bigint NOT NULL,
  report text NOT NULL,
  FOREIGN KEY (project,revision) REFERENCES history(project,revision) ON DELETE CASCADE
);
CREATE INDEX project_audits ON audits(project,revision,seq);

CREATE FUNCTION consentui_native.publish() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, consentui_native, pg_temp AS $$
BEGIN
  INSERT INTO history(project,revision,config) VALUES (NEW.id,NEW.revision,NEW.config);
  IF TG_OP = 'UPDATE' THEN
    DELETE FROM drafts WHERE project=NEW.id AND config=NEW.config;
    DELETE FROM notice_counts WHERE project=NEW.id;
    DELETE FROM variant_counts WHERE project=NEW.id;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER publication AFTER INSERT OR UPDATE ON projects
FOR EACH ROW EXECUTE FUNCTION consentui_native.publish();

CREATE FUNCTION consentui_native.trim_audits() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, consentui_native, pg_temp AS $$
BEGIN
  DELETE FROM audits WHERE project=NEW.project AND seq < (
    SELECT seq FROM audits WHERE project=NEW.project ORDER BY seq DESC OFFSET 29 LIMIT 1
  );
  RETURN NEW;
END
$$;
CREATE TRIGGER trim_audits AFTER INSERT ON audits
FOR EACH ROW EXECUTE FUNCTION consentui_native.trim_audits();
