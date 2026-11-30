-- Migration 0008: Add product_code to products and shipping columns to orders

-- 1. Product code / SKU for global search
ALTER TABLE products ADD COLUMN product_code TEXT;
CREATE INDEX IF NOT EXISTS idx_products_code ON products(product_code);

-- Backfill default SKU codes for all existing products (PTP-001, PTP-002, etc.)
UPDATE products SET product_code = 'PTP-' || printf('%03d', id) WHERE product_code IS NULL;

-- 2. Shipping method & fee on orders
ALTER TABLE orders ADD COLUMN shipping_method TEXT NOT NULL DEFAULT 'standard' CHECK(shipping_method IN ('standard','express'));
ALTER TABLE orders ADD COLUMN shipping_amount INTEGER NOT NULL DEFAULT 0;
