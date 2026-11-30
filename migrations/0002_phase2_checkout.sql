-- Phase 2 Checkout: Atomic stock constraints, orders tracking & indexes
PRAGMA defer_foreign_keys = ON;

-- 1. Rebuild product_sizes with CHECK (stock >= 0)
CREATE TABLE product_sizes_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  size TEXT NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  UNIQUE(product_id, size)
);

INSERT INTO product_sizes_new (id, product_id, size, stock)
  SELECT id, product_id, size, stock FROM product_sizes;

DROP TABLE product_sizes;
ALTER TABLE product_sizes_new RENAME TO product_sizes;

-- 2. Preserve and rebuild order_items and orders
-- Save order_items first to avoid ON DELETE CASCADE when orders table is dropped
CREATE TABLE order_items_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  size TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  price INTEGER NOT NULL
);

INSERT INTO order_items_new (id, order_id, product_id, size, quantity, price)
  SELECT id, order_id, product_id, size, quantity, price FROM order_items;

DROP TABLE order_items;

CREATE TABLE orders_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_ref TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  pincode TEXT NOT NULL,
  payment_mode TEXT NOT NULL CHECK(payment_mode IN ('cod','online')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('awaiting_payment','pending','paid','shipped','delivered','cancelled')),
  razorpay_order_id TEXT,
  razorpay_payment_id TEXT,
  total_amount INTEGER NOT NULL,
  expires_at TEXT,
  stock_released INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

INSERT INTO orders_new (
  id, order_ref, customer_name, phone, email, address, city, pincode,
  payment_mode, status, razorpay_order_id, razorpay_payment_id,
  total_amount, expires_at, stock_released, created_at
)
  SELECT
    id,
    'NB-LEGACY-' || id,
    customer_name,
    phone,
    email,
    address,
    city,
    pincode,
    payment_mode,
    status,
    razorpay_order_id,
    razorpay_payment_id,
    total_amount,
    NULL,
    0,
    created_at
  FROM orders;

DROP TABLE orders;

ALTER TABLE orders_new RENAME TO orders;
ALTER TABLE order_items_new RENAME TO order_items;

-- 3. Indexes
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_ref ON orders(order_ref);
CREATE INDEX IF NOT EXISTS idx_orders_razorpay_id ON orders(razorpay_order_id);
CREATE INDEX IF NOT EXISTS idx_orders_expiry ON orders(status, stock_released, expires_at);

PRAGMA defer_foreign_keys = OFF;
