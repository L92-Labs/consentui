-- Preserve the credential schema and never guess dates for existing keys.
CREATE TABLE IF NOT EXISTS passkey_details (
  credential TEXT PRIMARY KEY REFERENCES passkeys(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Passkey',
  created INTEGER,
  last_used INTEGER
);
INSERT OR IGNORE INTO passkey_details(credential) SELECT id FROM passkeys;
CREATE TRIGGER IF NOT EXISTS passkey_created AFTER INSERT ON passkeys BEGIN
  INSERT INTO passkey_details(credential,created)
  VALUES(NEW.id, CAST(unixepoch('subsec') * 1000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS passkey_used AFTER INSERT ON sessions BEGIN
  UPDATE passkey_details SET last_used=CAST(unixepoch('subsec') * 1000 AS INTEGER)
  WHERE credential=NEW.credential;
END;
CREATE TRIGGER IF NOT EXISTS passkey_removed AFTER DELETE ON passkeys BEGIN
  DELETE FROM passkey_details WHERE credential=OLD.id;
END;

-- WebAuthn IDs are base64url. A colon reserves a separate namespace for
-- dashboard sessions created with the workspace recovery key.
CREATE VIEW IF NOT EXISTS dashboard_sessions AS
  SELECT s.token_hash,s.origin,s.expires,p.owner,p.id AS current,p.rp
  FROM sessions s JOIN passkeys p ON p.id=s.credential
  UNION ALL
  SELECT s.token_hash,s.origin,s.expires,substr(s.credential,10),NULL,NULL
  FROM sessions s WHERE s.credential LIKE 'recovery:%';
CREATE TRIGGER IF NOT EXISTS forget_recovery_session AFTER DELETE ON workspaces BEGIN
  DELETE FROM sessions WHERE credential='recovery:'||OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS rotate_recovery_session AFTER UPDATE OF key_hash ON workspaces
 WHEN OLD.key_hash<>NEW.key_hash BEGIN
  DELETE FROM sessions WHERE credential='recovery:'||OLD.id;
END;
