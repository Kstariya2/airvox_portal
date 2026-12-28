CREATE TABLE IF NOT EXISTS campaign_attachment_chunks (
  attachment_id TEXT NOT NULL REFERENCES campaign_attachments(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (attachment_id, chunk_index)
);
CREATE TABLE IF NOT EXISTS brand_assets (
  id TEXT PRIMARY KEY,
  asset_type TEXT NOT NULL,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_by TEXT NOT NULL REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_brand_assets_type_created ON brand_assets(asset_type, created_at DESC);
CREATE TABLE IF NOT EXISTS brand_asset_chunks (
  asset_id TEXT NOT NULL REFERENCES brand_assets(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (asset_id, chunk_index)
);
