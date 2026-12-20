CREATE TABLE IF NOT EXISTS checker_reports (
  id TEXT PRIMARY KEY,
  expires INTEGER NOT NULL,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS checker_reports_expiry ON checker_reports(expires);
