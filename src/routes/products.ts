import { Hono } from 'hono';

const products = new Hono<{ Bindings: { DB: D1Database } }>();

// List products by category slug (with stock summary)
products.get('/', async (c) => {
  const categorySlug = c.req.query('category');
  let sql = `
    SELECT p.id, p.name, p.slug, p.price, p.image_key,
           COALESCE(SUM(ps.stock), 0) AS total_stock
    FROM products p
    LEFT JOIN product_sizes ps ON ps.product_id = p.id
  `;
  const params: unknown[] = [];
  if (categorySlug) {
    sql += ' JOIN categories c ON c.id = p.category_id WHERE c.slug = ?';
    params.push(categorySlug);
  }
  sql += ' GROUP BY p.id ORDER BY p.created_at DESC';
  const { results } = await c.env.DB.prepare(sql).bind(...params).all();
  return c.json(results);
});

// Single product with available sizes
products.get('/:slug', async (c) => {
  const slug = c.req.param('slug');
  const product = await c.env.DB.prepare(
    'SELECT id, name, slug, description, price, image_key FROM products WHERE slug = ?'
  ).bind(slug).first();
  if (!product) return c.json({ error: 'Not found' }, 404);

  const sizes = await c.env.DB.prepare(
    'SELECT size, stock FROM product_sizes WHERE product_id = ? ORDER BY id ASC'
  ).bind(product.id).all();

  return c.json({ ...product, sizes: sizes.results });
});

export default products;