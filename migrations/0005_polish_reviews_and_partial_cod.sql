-- Migration 0005: Storefront Polish, Reviews System, 6 Categories, and Partial COD Settings
PRAGMA defer_foreign_keys = ON;

-- 1. Site Settings Updates
INSERT INTO site_settings (key, value) VALUES ('hero_image_key', 'logo.png')
ON CONFLICT(key) DO UPDATE SET value = 'logo.png';

INSERT OR IGNORE INTO site_settings (key, value) VALUES ('cod_advance_paise', '20000');

-- 2. Reviews Table
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reviewer_name TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
  comment TEXT NOT NULL,
  order_ref TEXT,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  is_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_reviews_created ON reviews(created_at DESC);

-- 3. Partial COD Columns on orders
ALTER TABLE orders ADD COLUMN cod_advance_required INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN advance_paid_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN cod_due_amount INTEGER NOT NULL DEFAULT 0;

-- 4. Clean Reconcile of Categories and Products
DELETE FROM product_sizes;
DELETE FROM products;
DELETE FROM categories;

-- Insert the 6 Outerwear & Knitwear Categories
INSERT INTO categories (id, name, slug, sort_order, image_key) VALUES
  (1, 'Sweater / Cardigan', 'sweater-cardigan', 1, 'cat-sweater-cardigan.jpg'),
  (2, 'Jacket', 'jacket', 2, 'cat-jacket.jpg'),
  (3, 'Leather Jacket', 'leather-jacket', 3, 'cat-leather-jacket.jpg'),
  (4, 'Tweed Jacket', 'tweed-jacket', 4, 'cat-tweed-jacket.jpg'),
  (5, 'Fleece Jacket', 'fleece-jacket', 5, 'cat-fleece-jacket.jpg'),
  (6, 'Premium Jacket', 'premium-jacket', 6, 'cat-premium-jacket.jpg');

-- Insert 12 Starter Products (2 per category)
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
  (12, 6, 'Structured Longline Overcoat Jacket', 'structured-longline-overcoat', 'Minimalist architectural silhouette crafted with premium heavy melton cloth.', 799900, 'prod-longline-overcoat.jpg');

-- Insert Initial S/M/L/XL Stock for all 12 Products
INSERT INTO product_sizes (product_id, size, stock) VALUES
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

-- Seed 4 Realistic Default Reviews
INSERT INTO reviews (reviewer_name, rating, comment, is_verified, created_at)
SELECT 'Aanya Sharma', 5, 'The Chunky Cable-Knit Cardigan exceeded my expectations! The wool blend is so soft with zero itchiness, and the tortoiseshell buttons feel very premium. Arrived in beautiful packaging.', 1, datetime('now', '-3 days')
WHERE NOT EXISTS (SELECT 1 FROM reviews LIMIT 1);

INSERT INTO reviews (reviewer_name, rating, comment, is_verified, created_at)
SELECT 'Rhea Kapoor', 5, 'Ordered the Classic Parisian Tweed Jacket for a work conference. The fit is immaculate, structured yet comfortable. The gold buttons give it such a high-end designer look!', 1, datetime('now', '-2 days')
WHERE (SELECT COUNT(*) FROM reviews) = 1;

INSERT INTO reviews (reviewer_name, rating, comment, is_verified, created_at)
SELECT 'Devika Menon', 4, 'Loved the Plush Sherpa Fleece Jacket. Keeps me super warm during morning walks. Sizing was just slightly generous, but perfect for layering over a knit top.', 1, datetime('now', '-1 day')
WHERE (SELECT COUNT(*) FROM reviews) = 2;

INSERT INTO reviews (reviewer_name, rating, comment, is_verified, created_at)
SELECT 'Pooja Varma', 5, 'The Vintage Biker Leather Jacket is stunning! Stitching and vegan leather quality are 10/10. Also really appreciate the ₹200 COD advance system—very smooth and hassle-free checkout.', 1, datetime('now', '-4 hours')
WHERE (SELECT COUNT(*) FROM reviews) = 3;

PRAGMA defer_foreign_keys = OFF;
