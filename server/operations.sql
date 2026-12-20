-- Optional. Apply after the base schema. No row means unlimited.
CREATE TABLE IF NOT EXISTS workspace_limits (
  owner TEXT PRIMARY KEY NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_limit INTEGER NOT NULL CHECK (
    typeof(project_limit) = 'integer' AND project_limit BETWEEN 0 AND 9007199254740991
  )
);

CREATE TRIGGER IF NOT EXISTS enforce_project_limit BEFORE INSERT ON projects
WHEN EXISTS (
  SELECT 1 FROM workspace_limits AS l
  WHERE l.owner = NEW.owner
    AND l.project_limit <= (SELECT count(*) FROM projects WHERE owner = NEW.owner)
)
BEGIN
  SELECT RAISE(ABORT, 'Workspace project limit reached');
END;

-- Local SQLite connections may have foreign key enforcement off.
CREATE TRIGGER IF NOT EXISTS clear_workspace_limit AFTER DELETE ON workspaces
BEGIN
  DELETE FROM workspace_limits WHERE owner = OLD.id;
END;
