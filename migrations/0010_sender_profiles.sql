CREATE TABLE IF NOT EXISTS email_sender_profiles (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('gmail','zoho')),
  sender_name TEXT NOT NULL DEFAULT 'Airvox Logistics',
  sender_address TEXT NOT NULL COLLATE NOCASE,
  smtp_host TEXT NOT NULL,
  smtp_port INTEGER NOT NULL DEFAULT 465,
  encrypted_password TEXT NOT NULL,
  password_iv TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(provider, sender_address)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sender_profiles_single_default
ON email_sender_profiles(is_default) WHERE is_default=1;

-- Preserve the currently configured sender and its already-encrypted password.
INSERT OR IGNORE INTO email_sender_profiles
  (id,provider,sender_name,sender_address,smtp_host,smtp_port,encrypted_password,password_iv,is_default,created_at,updated_at)
SELECT
  'legacy-' || lower(provider), lower(provider), sender_name, sender_address, smtp_host, smtp_port,
  encrypted_password, password_iv, 1, updated_at, updated_at
FROM email_settings
WHERE id=1;

ALTER TABLE campaigns ADD COLUMN sender_profile_id TEXT REFERENCES email_sender_profiles(id);

-- Existing campaigns inherit the sender that was configured when this migration runs.
UPDATE campaigns
SET sender_profile_id=(SELECT id FROM email_sender_profiles WHERE is_default=1 LIMIT 1)
WHERE sender_profile_id IS NULL AND EXISTS (SELECT 1 FROM email_sender_profiles);
