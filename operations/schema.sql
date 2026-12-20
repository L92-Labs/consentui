-- Idempotent. Operator-owned schema; no public routes read it.
CREATE SCHEMA IF NOT EXISTS consent_qa;
CREATE TABLE IF NOT EXISTS consent_qa.jobs (
  id bigserial PRIMARY KEY,
  origin text NOT NULL,
  spec jsonb NOT NULL,
  approved_by text NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','leased','done','dead')),
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  run_after timestamptz NOT NULL DEFAULT now(),
  lease_owner text,
  lease_token uuid,
  lease_until timestamptz,
  outcome text,
  report jsonb,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jobs_ready ON consent_qa.jobs (run_after)
  WHERE status IN ('queued','leased');
-- One row per origin per UTC day: hard cap on enqueued jobs.
CREATE TABLE IF NOT EXISTS consent_qa.budgets (
  origin text NOT NULL,
  day date NOT NULL,
  used int NOT NULL DEFAULT 0,
  PRIMARY KEY (origin, day)
);
