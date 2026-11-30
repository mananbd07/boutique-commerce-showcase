-- Phase 3 Admin Panel: Sessions, rate-limiting, product gallery, and default site settings

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  attempted_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_ip ON login_attempts(ip_hash, attempted_at);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expiry ON admin_sessions(expires_at);

-- Add gallery_keys column to products for multiple gallery images per product
ALTER TABLE products ADD COLUMN gallery_keys TEXT NOT NULL DEFAULT '[]';

-- Insert default site_settings rows for seller contact and config
INSERT OR IGNORE INTO site_settings (key, value) VALUES
  ('brand_name', 'Ananya'),
  ('contact_email', 'hello@ananya.example'),
  ('contact_phone', '+91 98765 43210'),
  ('whatsapp_number', '919876543210'),
  ('instagram_url', 'https://instagram.com/ananya'),
  ('low_stock_threshold', '3'),
  ('footer_note', 'Softly tailored. Thoughtfully made.');
