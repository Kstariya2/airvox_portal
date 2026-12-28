CREATE TABLE IF NOT EXISTS email_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  html TEXT NOT NULL,
  is_builtin INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_templates_default
  ON email_templates(is_default, name);
ALTER TABLE campaigns ADD COLUMN email_template_id TEXT;
ALTER TABLE campaigns ADD COLUMN email_template_name TEXT;
ALTER TABLE campaigns ADD COLUMN email_template_html TEXT;
CREATE INDEX IF NOT EXISTS idx_campaigns_email_template
  ON campaigns(email_template_id, created_at);
