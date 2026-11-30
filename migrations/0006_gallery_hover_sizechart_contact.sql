-- ============================================================================
-- Migration 0006: Category Gallery Keys, Size Chart, and Contact / Instagram Settings
-- ============================================================================

-- 1. Add gallery_keys to categories for hover photo preview cycling
ALTER TABLE categories ADD COLUMN gallery_keys TEXT NOT NULL DEFAULT '[]';

-- 2. Update site_settings with new contact details, dual Instagrams, and Size Chart key
INSERT INTO site_settings (key, value) VALUES
  ('contact_phone', '+91 9876543210'),
  ('whatsapp_number', '919876543210'),
  ('contact_email', 'hello@example-boutique.in'),
  ('footer_contact', '+91 9876543210'),
  ('instagram_url', 'https://instagram.com/demo-boutique'),
  ('instagram_label', 'demo-boutique'),
  ('instagram_url_2', 'https://instagram.com/demo-boutique-studio'),
  ('instagram_label_2', 'Demo Studio'),
  ('size_chart_image_key', 'size-chart.jpeg')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;
