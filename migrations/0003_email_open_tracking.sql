ALTER TABLE campaigns ADD COLUMN track_opens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE recipients ADD COLUMN first_opened_at TEXT;

CREATE INDEX IF NOT EXISTS idx_recipients_campaign_opened
  ON recipients(campaign_id, first_opened_at);
