CREATE TABLE IF NOT EXISTS challenges (
 challenge TEXT PRIMARY KEY, action TEXT NOT NULL, origin TEXT NOT NULL,
 owner TEXT, recovery_hash TEXT, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS challenge_expiry ON challenges(expires);
CREATE TABLE IF NOT EXISTS passkeys (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, rp TEXT NOT NULL, public_key TEXT NOT NULL,
 counter INTEGER NOT NULL, signup_hash TEXT
);
CREATE INDEX IF NOT EXISTS credentials_by_owner ON passkeys(owner);
CREATE TRIGGER IF NOT EXISTS enroll AFTER INSERT ON passkeys WHEN NEW.signup_hash IS NOT NULL BEGIN
 INSERT INTO workspaces VALUES(NEW.signup_hash, NEW.owner);
 UPDATE passkeys SET signup_hash=NULL WHERE id=NEW.id;
END;
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, credential TEXT NOT NULL, expires INTEGER NOT NULL, origin TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
CREATE INDEX IF NOT EXISTS sessions_by_key ON sessions(credential);
CREATE TRIGGER IF NOT EXISTS revoke AFTER DELETE ON passkeys BEGIN
 DELETE FROM sessions WHERE credential=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS remove_workspace_access AFTER DELETE ON workspaces BEGIN
 DELETE FROM challenges WHERE owner=OLD.id;
 DELETE FROM sessions WHERE credential IN (SELECT id FROM passkeys WHERE owner=OLD.id);
 DELETE FROM passkeys WHERE owner=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS require_workspace BEFORE INSERT ON passkeys
 WHEN NEW.signup_hash IS NULL AND NOT EXISTS (SELECT 1 FROM workspaces WHERE id=NEW.owner)
 BEGIN SELECT RAISE(ABORT,'Unknown workspace'); END;
