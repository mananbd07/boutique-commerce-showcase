-- Migration 0004: Rebranding to packingtoprofit & Category Card Images

-- 1. Add cover image column to categories
ALTER TABLE categories ADD COLUMN image_key TEXT;

-- 2. Update site_settings for packingtoprofit brand and logo key
INSERT INTO site_settings (key, value) VALUES ('brand_name', 'packingtoprofit')
  ON CONFLICT(key) DO UPDATE SET value = 'packingtoprofit';

INSERT INTO site_settings (key, value) VALUES ('hero_name', 'packingtoprofit')
  ON CONFLICT(key) DO UPDATE SET value = 'packingtoprofit';

INSERT INTO site_settings (key, value) VALUES ('logo_image_key', 'logo.png')
  ON CONFLICT(key) DO UPDATE SET value = 'logo.png';

INSERT INTO site_settings (key, value) VALUES ('footer_contact', 'hello@example-boutique.in')
  ON CONFLICT(key) DO UPDATE SET value = 'hello@example-boutique.in';

INSERT INTO site_settings (key, value) VALUES ('contact_email', 'hello@example-boutique.in')
  ON CONFLICT(key) DO UPDATE SET value = 'hello@example-boutique.in';

INSERT INTO site_settings (key, value) VALUES ('footer_instagram', 'https://instagram.com/demo-boutique')
  ON CONFLICT(key) DO UPDATE SET value = 'https://instagram.com/demo-boutique';

INSERT INTO site_settings (key, value) VALUES ('instagram_url', 'https://instagram.com/demo-boutique')
  ON CONFLICT(key) DO UPDATE SET value = 'https://instagram.com/demo-boutique';
