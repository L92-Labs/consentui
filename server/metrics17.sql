-- Counts for the current revision only. No events, timestamps or receipt keys.
CREATE TABLE IF NOT EXISTS variant_counts (
  project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  variant TEXT NOT NULL CHECK(variant IN ('panel','bar')),
  shown INTEGER NOT NULL,
  answered INTEGER NOT NULL,
  granted INTEGER NOT NULL,
  refused INTEGER NOT NULL,
  PRIMARY KEY(project,variant),
  CHECK(granted+refused=answered)
);
CREATE TRIGGER IF NOT EXISTS clear_variant_counts AFTER DELETE ON projects BEGIN
  DELETE FROM variant_counts WHERE project=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS reset_variant_counts AFTER UPDATE ON projects BEGIN
  DELETE FROM variant_counts WHERE project=OLD.id;
END;

-- Keep only the UTC date of each new publication. Do not guess legacy dates.
CREATE TABLE IF NOT EXISTS revision_dates (
  project TEXT NOT NULL, revision INTEGER NOT NULL, published TEXT NOT NULL,
  PRIMARY KEY(project,revision)
);
CREATE TRIGGER IF NOT EXISTS date_publication AFTER INSERT ON history BEGIN
  INSERT INTO revision_dates(project,revision,published) VALUES(NEW.project,NEW.revision,date('now'));
END;
CREATE TRIGGER IF NOT EXISTS clear_revision_dates AFTER DELETE ON projects BEGIN
  DELETE FROM revision_dates WHERE project=OLD.id;
END;
