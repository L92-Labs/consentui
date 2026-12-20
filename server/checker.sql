-- One shared aggregate counter. No submitted URLs, client IDs or scan results.
CREATE TABLE IF NOT EXISTS checker_budget(
  id INTEGER PRIMARY KEY CHECK(id=1),
  day TEXT NOT NULL,
  used INTEGER NOT NULL
);
