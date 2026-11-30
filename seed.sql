-- Database Seed File for packingtoprofit
PRAGMA defer_foreign_keys = ON;

-- Categories
INSERT INTO categories (id, name, slug, sort_order, image_key) VALUES
  (1, 'Sweater / Cardigan', 'sweater-cardigan', 1, 'cat-sweater-cardigan.jpg'),
  (2, 'Jacket', 'jacket', 2, 'cat-jacket.jpg'),
  (3, 'Leather Jacket', 'leather-jacket', 3, 'cat-leather-jacket.jpg'),
  (4, 'Tweed Jacket', 'tweed-jacket', 4, 'cat-tweed-jacket.jpg'),
  (5, 'Fleece Jacket', 'fleece-jacket', 5, 'cat-fleece-jacket.jpg'),
  (6, 'Premium Jacket', 'premium-jacket', 6, 'cat-premium-jacket.jpg')
ON CONFLICT(slug) DO UPDATE SET name = excluded.name, image_key = excluded.image_key, sort_order = excluded.sort_order;

-- Starter Products
INSERT INTO products (id, category_id, name, slug, description, price, image_key) VALUES
  (1, 1, 'Chunky Cable-Knit Cardigan', 'chunky-cable-knit-cardigan', 'A luxuriously soft oversized cardigan crafted with an airy wool blend and tortoiseshell buttons.', 299900, 'prod-chunky-cardigan.jpg'),
  (2, 1, 'Cloud Ribbed Turtleneck Sweater', 'cloud-ribbed-turtleneck', 'Classic ribbed turtleneck sweater in soft oat cream. Essential everyday winter layer.', 249900, 'prod-ribbed-turtleneck.jpg'),
  (3, 2, 'Tailored Wool Trench Jacket', 'tailored-wool-trench-jacket', 'Structured double-breasted short trench jacket in warm brushed caramel wool.', 449900, 'prod-wool-trench.jpg'),
  (4, 2, 'Utility Canvas Field Jacket', 'utility-canvas-field-jacket', 'Relaxed vintage-inspired utility jacket with storm flap and roomy flap pockets.', 349900, 'prod-field-jacket.jpg'),
  (5, 3, 'Vintage Biker Leather Jacket', 'vintage-biker-leather-jacket', 'Supple vegan leather biker jacket with asymmetric silver hardware and notch lapels.', 599900, 'prod-biker-leather.jpg'),
  (6, 3, 'Cropped Leather Moto Jacket', 'cropped-leather-moto-jacket', 'Contemporary cropped silhouette with clean zip cuffs and snap collar.', 549900, 'prod-moto-leather.jpg'),
  (7, 4, 'Classic Parisian Tweed Jacket', 'classic-parisian-tweed-jacket', 'Timeless woven bouclé tweed jacket with embossed gold buttons and delicate fringed trim.', 499900, 'prod-parisian-tweed.jpg'),
  (8, 4, 'Houndstooth Cropped Tweed Jacket', 'houndstooth-cropped-tweed', 'Monochrome micro houndstooth tweed jacket with neat boxy cut and satin lining.', 479900, 'prod-houndstooth-tweed.jpg'),
  (9, 5, 'Plush Sherpa Fleece Zip Jacket', 'plush-sherpa-fleece-jacket', 'Ultra-cozy high-pile fleece jacket with contrast woven chest pocket and mock neck.', 329900, 'prod-sherpa-fleece.jpg'),
  (10, 5, 'Quilted Fleece Liner Jacket', 'quilted-fleece-liner-jacket', 'Lightweight quilted hybrid fleece jacket with curved hem and tonal binding.', 369900, 'prod-quilted-fleece.jpg'),
  (11, 6, 'Cashmere-Blend Tailored Blazer', 'cashmere-tailored-blazer', 'Impeccably tailored double-breasted blazer woven in luxury brushed cashmere blend.', 699900, 'prod-cashmere-blazer.jpg'),
  (12, 6, 'Structured Longline Overcoat Jacket', 'structured-longline-overcoat', 'Minimalist architectural silhouette crafted with premium heavy melton cloth.', 799900, 'prod-longline-overcoat.jpg')
ON CONFLICT(slug) DO UPDATE SET price = excluded.price, description = excluded.description, image_key = excluded.image_key;

-- Product Sizes
INSERT OR IGNORE INTO product_sizes (product_id, size, stock) VALUES
  (1, 'S', 5), (1, 'M', 7), (1, 'L', 4), (1, 'XL', 3),
  (2, 'S', 6), (2, 'M', 8), (2, 'L', 5), (2, 'XL', 2),
  (3, 'S', 4), (3, 'M', 6), (3, 'L', 4), (3, 'XL', 2),
  (4, 'S', 5), (4, 'M', 5), (4, 'L', 3), (4, 'XL', 3),
  (5, 'S', 3), (5, 'M', 6), (5, 'L', 5), (5, 'XL', 2),
  (6, 'S', 4), (6, 'M', 5), (6, 'L', 3), (6, 'XL', 2),
  (7, 'S', 5), (7, 'M', 8), (7, 'L', 4), (7, 'XL', 2),
  (8, 'S', 4), (8, 'M', 6), (8, 'L', 3), (8, 'XL', 2),
  (9, 'S', 6), (9, 'M', 9), (9, 'L', 6), (9, 'XL', 4),
  (10, 'S', 5), (10, 'M', 7), (10, 'L', 4), (10, 'XL', 3),
  (11, 'S', 3), (11, 'M', 5), (11, 'L', 3), (11, 'XL', 2),
  (12, 'S', 4), (12, 'M', 6), (12, 'L', 4), (12, 'XL', 2);

-- Site Settings
INSERT INTO site_settings (key, value) VALUES
  ('brand_name', 'packingtoprofit'),
  ('hero_name', 'packingtoprofit'),
  ('hero_tagline', 'Softly tailored. Thoughtfully made.'),
  ('hero_bio', 'A small studio collection for women who dress for themselves — easy layers, honest fabrics, and a little everyday softness.'),
  ('hero_image_key', 'logo.png'),
  ('logo_image_key', 'logo.png'),
  ('cod_advance_paise', '20000'),
  ('footer_contact', '+91 9876543210'),
  ('contact_email', 'hello@example-boutique.in'),
  ('contact_phone', '+91 9876543210'),
  ('whatsapp_number', '919876543210'),
  ('footer_instagram', 'https://instagram.com/demo-boutique'),
  ('instagram_url', 'https://instagram.com/demo-boutique'),
  ('instagram_label', 'demo-boutique'),
  ('instagram_url_2', 'https://instagram.com/demo-boutique-studio'),
  ('instagram_label_2', 'Demo Studio'),
  ('size_chart_image_key', 'size-chart.jpeg'),
  ('low_stock_threshold', '3'),
  ('footer_policies', 'Shipping & returns · Privacy · Terms')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;

PRAGMA defer_foreign_keys = OFF;
