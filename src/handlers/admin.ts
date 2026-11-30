import type { Context } from 'hono';
import type { Bindings } from '../index';
import {
  requireAdmin,
  getClientIpHash,
  checkRateLimit,
  recordFailedAttempt,
  clearLoginAttempts,
  createAdminSession,
  deleteAdminSession,
  setSessionCookie,
  clearSessionCookie,
  getSessionCookie,
  verifyPassword,
  generateTokenHex,
} from '../lib/auth';

type AppContext = Context<{ Bindings: Bindings }>;

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function parseGalleryKeys(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const val = raw.trim();
  if (!val) return [];
  if (val.startsWith('[')) {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((s) => s.trim());
      }
    } catch {
      // Fall through to comma-separated
    }
  }
  return val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// 1. Auth Handlers
// ---------------------------------------------------------------------------

export async function handleAdminLogin(c: AppContext): Promise<Response> {
  const ipHash = await getClientIpHash(c);
  const { blocked } = await checkRateLimit(c.env.DB, ipHash);

  if (blocked) {
    return c.json(
      { error: 'Too many failed login attempts. Please try again in 15 minutes.' },
      429
    );
  }

  let body: { password?: unknown };
  try {
    body = (await c.req.json()) as { password?: unknown };
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  const password = typeof body.password === 'string' ? body.password : '';
  const storedHash = c.env.ADMIN_PASSWORD_HASH?.trim();

  if (!storedHash) {
    console.error('[admin] ADMIN_PASSWORD_HASH is not configured on the Worker');
    return c.json(
      { error: 'Admin authentication is not configured. Set ADMIN_PASSWORD_HASH.' },
      500
    );
  }

  const isValid = await verifyPassword(password, storedHash);

  if (!isValid) {
    await recordFailedAttempt(c.env.DB, ipHash);
    return c.json({ error: 'Invalid admin password' }, 401);
  }

  await clearLoginAttempts(c.env.DB, ipHash);
  const token = await createAdminSession(c.env.DB);
  setSessionCookie(c, token);

  return c.json({ ok: true });
}

export async function handleAdminLogout(c: AppContext): Promise<Response> {
  const token = getSessionCookie(c);
  await deleteAdminSession(c.env.DB, token);
  clearSessionCookie(c);
  return c.json({ ok: true });
}

export async function handleAdminMe(c: AppContext): Promise<Response> {
  const isAuth = await requireAdmin(c);
  if (!isAuth) {
    return c.json({ authenticated: false, error: 'Unauthorized' }, 401);
  }
  return c.json({ authenticated: true });
}

// ---------------------------------------------------------------------------
// 2. Dashboard
// ---------------------------------------------------------------------------

export async function handleGetDashboard(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  // Get threshold from settings or default to 3
  const thresholdSetting = await c.env.DB.prepare(
    `SELECT value FROM site_settings WHERE key = 'low_stock_threshold' LIMIT 1`
  ).first<{ value: string }>();
  const threshold = Math.max(1, parseInt(thresholdSetting?.value || '3', 10) || 3);

  // Today in IST (+05:30)
  const todayRow = await c.env.DB.prepare(
    `SELECT
       COUNT(*) AS order_count,
       COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_amount ELSE 0 END), 0) AS revenue_paise,
       COUNT(CASE WHEN status IN ('pending', 'awaiting_payment') THEN 1 END) AS pending_count,
       COUNT(CASE WHEN status = 'paid' THEN 1 END) AS paid_count
     FROM orders
     WHERE date(datetime(created_at, '+5 hours', '+30 minutes')) = date(datetime('now', '+5 hours', '+30 minutes'))`
  ).first<{
    order_count: number;
    revenue_paise: number;
    pending_count: number;
    paid_count: number;
  }>();

  // Status breakdown
  const { results: statusRows } = await c.env.DB.prepare(
    `SELECT status, COUNT(*) AS count FROM orders GROUP BY status`
  ).all<{ status: string; count: number }>();

  const statusCounts: Record<string, number> = {
    awaiting_payment: 0,
    pending: 0,
    paid: 0,
    shipped: 0,
    delivered: 0,
    cancelled: 0,
  };
  for (const row of statusRows ?? []) {
    statusCounts[row.status] = Number(row.count) || 0;
  }

  // Low stock items
  const { results: lowStock } = await c.env.DB.prepare(
    `SELECT ps.id, ps.product_id, ps.size, ps.stock, p.name AS product_name, p.image_key
     FROM product_sizes ps
     JOIN products p ON p.id = ps.product_id
     WHERE ps.stock <= ?
     ORDER BY ps.stock ASC, p.name ASC`
  )
    .bind(threshold)
    .all<{
      id: number;
      product_id: number;
      size: string;
      stock: number;
      product_name: string;
      image_key: string | null;
    }>();

  // Out of stock products (sum of stock across all sizes is 0)
  const { results: outOfStock } = await c.env.DB.prepare(
    `SELECT p.id, p.name, p.slug, p.image_key, COALESCE(SUM(ps.stock), 0) AS total_stock
     FROM products p
     LEFT JOIN product_sizes ps ON ps.product_id = p.id
     GROUP BY p.id
     HAVING total_stock = 0
     ORDER BY p.name ASC`
  ).all<{
    id: number;
    name: string;
    slug: string;
    image_key: string | null;
    total_stock: number;
  }>();

  // Recent 5 orders
  const { results: recentOrders } = await c.env.DB.prepare(
    `SELECT id, order_ref, customer_name, phone, payment_mode, status, total_amount, created_at
     FROM orders
     ORDER BY created_at DESC, id DESC
     LIMIT 5`
  ).all<{
    id: number;
    order_ref: string;
    customer_name: string;
    phone: string;
    payment_mode: string;
    status: string;
    total_amount: number;
    created_at: string;
  }>();

  return c.json({
    today: {
      order_count: Number(todayRow?.order_count ?? 0),
      revenue_paise: Number(todayRow?.revenue_paise ?? 0),
      pending_count: Number(todayRow?.pending_count ?? 0),
      paid_count: Number(todayRow?.paid_count ?? 0),
    },
    status_counts: statusCounts,
    low_stock: (lowStock ?? []).map((item) => ({
      ...item,
      stock: Number(item.stock),
    })),
    out_of_stock_products: outOfStock ?? [],
    recent_orders: (recentOrders ?? []).map((o) => ({
      ...o,
      total_amount: Number(o.total_amount),
    })),
  });
}

// ---------------------------------------------------------------------------
// 3. R2 Image & Media Upload
// ---------------------------------------------------------------------------

export async function handleUploadImage(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const contentTypeHeader = c.req.header('content-type') || '';
  if (!contentTypeHeader.includes('multipart/form-data')) {
    return c.json({ error: 'Expected multipart/form-data' }, 400);
  }

  let formData: FormData;
  try {
    formData = await c.req.formData();
  } catch {
    return c.json({ error: 'Failed to parse form data' }, 400);
  }

  const file = formData.get('file');
  if (!file || typeof file === 'string' || !(file instanceof File)) {
    return c.json({ error: 'File is required in "file" form field' }, 400);
  }

  const allowedTypes: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/avif': 'avif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
  };

  const ext = allowedTypes[file.type.toLowerCase()];
  if (!ext) {
    return c.json(
      { error: 'Only JPEG, PNG, WebP, AVIF images and MP4, WebM videos are supported' },
      400
    );
  }

  const isVideo = ext === 'mp4' || ext === 'webm' || file.type.startsWith('video/');
  const maxLimit = isVideo ? 15 * 1024 * 1024 : 5 * 1024 * 1024;

  if (file.size > maxLimit) {
    return c.json(
      { error: `File size exceeds maximum limit of ${isVideo ? '15MB' : '5MB'}` },
      400
    );
  }

  const randomHex = generateTokenHex().slice(0, 8);
  const key = `uploads/${Date.now()}-${randomHex}.${ext}`;

  const arrayBuffer = await file.arrayBuffer();
  await c.env.BUCKET.put(key, arrayBuffer, {
    httpMetadata: {
      contentType: file.type || (isVideo ? 'video/mp4' : 'image/jpeg'),
    },
  });

  return c.json(
    {
      ok: true,
      key,
      url: `/images/${key}`,
      media_type: isVideo ? 'video' : 'image',
    },
    201
  );
}

// ---------------------------------------------------------------------------
// 4. Categories CRUD
// ---------------------------------------------------------------------------

export async function handleGetCategories(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const { results } = await c.env.DB.prepare(
    `SELECT c.id, c.name, c.slug, c.sort_order, c.image_key, c.gallery_keys, COUNT(p.id) AS product_count
     FROM categories c
     LEFT JOIN products p ON p.category_id = c.id
     GROUP BY c.id
     ORDER BY c.sort_order ASC, c.id ASC`
  ).all<{
    id: number;
    name: string;
    slug: string;
    sort_order: number;
    image_key: string | null;
    gallery_keys: string | null;
    product_count: number;
  }>();

  return c.json(
    (results ?? []).map((cat) => ({
      ...cat,
      sort_order: Number(cat.sort_order),
      gallery_keys: parseGalleryKeys(cat.gallery_keys),
      product_count: Number(cat.product_count),
    }))
  );
}

export async function handleCreateCategory(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const body = (await c.req.json().catch(() => null)) as {
    name?: string;
    slug?: string;
    sort_order?: number;
    image_key?: string;
    gallery_keys?: string[] | string;
  } | null;

  const name = body?.name?.trim();
  if (!name) {
    return c.json({ error: 'Category name is required' }, 400);
  }

  const slug = body?.slug?.trim() || slugify(name);
  const sortOrder = Number.isInteger(body?.sort_order) ? Number(body?.sort_order) : 0;
  const imageKey = body?.image_key?.trim() || null;
  const galleryKeys = Array.isArray(body?.gallery_keys)
    ? JSON.stringify(body?.gallery_keys)
    : typeof body?.gallery_keys === 'string'
      ? body.gallery_keys.trim()
      : '[]';

  try {
    const res = await c.env.DB.prepare(
      `INSERT INTO categories (name, slug, sort_order, image_key, gallery_keys) VALUES (?, ?, ?, ?, ?)`
    )
      .bind(name, slug, sortOrder, imageKey, galleryKeys)
      .run();

    return c.json(
      {
        ok: true,
        category: {
          id: res.meta.last_row_id,
          name,
          slug,
          sort_order: sortOrder,
          image_key: imageKey,
          gallery_keys: parseGalleryKeys(galleryKeys),
        },
      },
      201
    );
  } catch (err: unknown) {
    const msg = String((err as { message?: string })?.message ?? err);
    if (/unique/i.test(msg)) {
      return c.json({ error: 'A category with this name or slug already exists' }, 409);
    }
    return c.json({ error: 'Failed to create category' }, 500);
  }
}

export async function handleUpdateCategory(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid category ID' }, 400);
  }

  const body = (await c.req.json().catch(() => null)) as {
    name?: string;
    slug?: string;
    sort_order?: number;
    image_key?: string;
    gallery_keys?: string[] | string;
  } | null;

  const name = body?.name?.trim();
  if (!name) {
    return c.json({ error: 'Category name is required' }, 400);
  }

  const slug = body?.slug?.trim() || slugify(name);
  const sortOrder = Number.isInteger(body?.sort_order) ? Number(body?.sort_order) : 0;
  const imageKey = body?.image_key !== undefined ? (body.image_key?.trim() || null) : undefined;
  const galleryKeys = body?.gallery_keys !== undefined
    ? (Array.isArray(body.gallery_keys) ? JSON.stringify(body.gallery_keys) : String(body.gallery_keys).trim())
    : undefined;

  try {
    let sql = `UPDATE categories SET name = ?, slug = ?, sort_order = ?`;
    const params: Array<string | number | null> = [name, slug, sortOrder];

    if (imageKey !== undefined) {
      sql += `, image_key = ?`;
      params.push(imageKey);
    }

    if (galleryKeys !== undefined) {
      sql += `, gallery_keys = ?`;
      params.push(galleryKeys);
    }

    sql += ` WHERE id = ?`;
    params.push(id);

    await c.env.DB.prepare(sql).bind(...params).run();

    return c.json({
      ok: true,
      category: {
        id,
        name,
        slug,
        sort_order: sortOrder,
        image_key: imageKey,
        gallery_keys: galleryKeys ? parseGalleryKeys(galleryKeys) : undefined,
      },
    });
  } catch (err: unknown) {
    const msg = String((err as { message?: string })?.message ?? err);
    if (/unique/i.test(msg)) {
      return c.json({ error: 'A category with this name or slug already exists' }, 409);
    }
    return c.json({ error: 'Failed to update category' }, 500);
  }
}

export async function handleDeleteCategory(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid category ID' }, 400);
  }

  const countRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS count FROM products WHERE category_id = ?`
  )
    .bind(id)
    .first<{ count: number }>();

  const productCount = Number(countRow?.count ?? 0);
  const force = c.req.query('force') === 'true';

  if (productCount > 0 && !force) {
    return c.json(
      {
        error: `Category contains ${productCount} product(s). Move or delete them first, or confirm force delete.`,
      },
      409
    );
  }

  await c.env.DB.prepare(`DELETE FROM categories WHERE id = ?`).bind(id).run();
  return c.json({ ok: true });
}

// ---------------------------------------------------------------------------
// 5. Products & Per-Size Stock CRUD
// ---------------------------------------------------------------------------

export async function handleGetProducts(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const { results: productRows } = await c.env.DB.prepare(
    `SELECT p.id, p.category_id, c.name AS category_name, p.name, p.slug, p.product_code,
            p.description, p.price, p.image_key, p.gallery_keys, p.created_at,
            COALESCE(SUM(ps.stock), 0) AS total_stock
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN product_sizes ps ON ps.product_id = p.id
     GROUP BY p.id
     ORDER BY p.created_at DESC, p.id DESC`
  ).all<{
    id: number;
    category_id: number;
    category_name: string | null;
    name: string;
    slug: string;
    product_code: string | null;
    description: string | null;
    price: number;
    image_key: string | null;
    gallery_keys: string | null;
    created_at: string;
    total_stock: number;
  }>();

  const { results: sizeRows } = await c.env.DB.prepare(
    `SELECT id, product_id, size, stock FROM product_sizes ORDER BY id ASC`
  ).all<{ id: number; product_id: number; size: string; stock: number }>();

  const sizesByProduct = new Map<number, Array<{ id: number; size: string; stock: number }>>();
  for (const s of sizeRows ?? []) {
    const list = sizesByProduct.get(s.product_id) || [];
    list.push({ id: s.id, size: s.size, stock: Number(s.stock) });
    sizesByProduct.set(s.product_id, list);
  }

  const products = (productRows ?? []).map((p) => ({
    ...p,
    product_code: p.product_code || `PTP-${String(p.id).padStart(3, '0')}`,
    price: Number(p.price),
    total_stock: Number(p.total_stock),
    gallery_keys: parseGalleryKeys(p.gallery_keys),
    sizes: sizesByProduct.get(p.id) || [],
  }));

  return c.json(products);
}

export async function handleCreateProduct(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const body = (await c.req.json().catch(() => null)) as {
    category_id?: number;
    name?: string;
    slug?: string;
    product_code?: string;
    description?: string;
    price_paise?: number;
    image_key?: string;
    gallery_keys?: string[] | string;
    sizes?: Array<{ size: string; stock: number }>;
  } | null;

  const name = body?.name?.trim();
  if (!name) return c.json({ error: 'Product name is required' }, 400);

  const categoryId = Number(body?.category_id);
  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    return c.json({ error: 'Valid category_id is required' }, 400);
  }

  const pricePaise = Number(body?.price_paise);
  if (!Number.isInteger(pricePaise) || pricePaise <= 0) {
    return c.json({ error: 'Price in paise must be a positive whole integer' }, 400);
  }

  const baseSlug = (body?.slug && body.slug.trim().length > 0) ? body.slug.trim() : slugify(name) || 'product';
  let slug = baseSlug;
  const existingSlugRow = await c.env.DB.prepare('SELECT id FROM products WHERE slug = ? LIMIT 1')
    .bind(slug)
    .first<{ id: number }>();

  if (existingSlugRow) {
    let counter = 2;
    while (true) {
      const candidate = `${baseSlug}-${counter}`;
      const conflict = await c.env.DB.prepare('SELECT id FROM products WHERE slug = ? LIMIT 1')
        .bind(candidate)
        .first<{ id: number }>();
      if (!conflict) {
        slug = candidate;
        break;
      }
      counter++;
    }
  }

  const rawProductCode = body?.product_code?.trim() || null;
  const description = body?.description?.trim() || null;
  const imageKey = body?.image_key?.trim() || null;
  const galleryKeys = Array.isArray(body?.gallery_keys)
    ? JSON.stringify(body?.gallery_keys)
    : typeof body?.gallery_keys === 'string'
      ? body.gallery_keys.trim()
      : '[]';

  try {
    const res = await c.env.DB.prepare(
      `INSERT INTO products (category_id, name, slug, product_code, description, price, image_key, gallery_keys)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(categoryId, name, slug, rawProductCode, description, pricePaise, imageKey, galleryKeys)
      .run();

    const productId = Number(res.meta.last_row_id);
    const finalProductCode = rawProductCode || `PTP-${String(productId).padStart(3, '0')}`;

    if (!rawProductCode) {
      await c.env.DB.prepare(`UPDATE products SET product_code = ? WHERE id = ?`)
        .bind(finalProductCode, productId)
        .run();
    }

    // Insert sizes: use provided sizes or default 6 sizes with stock 1
    const DEFAULT_PRODUCT_SIZES: Array<{ size: string; stock: number }> = [
      { size: 'XS', stock: 1 },
      { size: 'S', stock: 1 },
      { size: 'M', stock: 1 },
      { size: 'L', stock: 1 },
      { size: 'XL', stock: 1 },
      { size: 'XXL', stock: 1 },
    ];

    const inputSizes = Array.isArray(body?.sizes) && body.sizes.length > 0
      ? body.sizes
      : DEFAULT_PRODUCT_SIZES;

    const sizeStatements = inputSizes
      .filter((s) => s.size && typeof s.size === 'string' && s.size.trim())
      .map((s) => {
        const sizeName = s.size.trim();
        const stock = Math.max(0, Math.floor(Number(s.stock) ?? 1));
        return c.env.DB.prepare(
          `INSERT INTO product_sizes (product_id, size, stock) VALUES (?, ?, ?)`
        ).bind(productId, sizeName, stock);
      });

    if (sizeStatements.length > 0) {
      await c.env.DB.batch(sizeStatements);
    }

    return c.json({ ok: true, id: productId, slug, product_code: finalProductCode }, 201);
  } catch (err: unknown) {
    const msg = String((err as { message?: string })?.message ?? err);
    if (/unique/i.test(msg)) {
      return c.json({ error: 'A product with this slug already exists' }, 409);
    }
    console.error('[admin] Create product failed:', err);
    return c.json({ error: 'Failed to create product' }, 500);
  }
}

export async function handleUpdateProduct(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid product ID' }, 400);
  }

  const body = (await c.req.json().catch(() => null)) as {
    category_id?: number;
    name?: string;
    slug?: string;
    product_code?: string;
    description?: string;
    price_paise?: number;
    image_key?: string;
    gallery_keys?: string[] | string;
  } | null;

  const name = body?.name?.trim();
  if (!name) return c.json({ error: 'Product name is required' }, 400);

  const categoryId = Number(body?.category_id);
  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    return c.json({ error: 'Valid category_id is required' }, 400);
  }

  const pricePaise = Number(body?.price_paise);
  if (!Number.isInteger(pricePaise) || pricePaise <= 0) {
    return c.json({ error: 'Price must be greater than zero' }, 400);
  }

  const slug = body?.slug !== undefined ? (body.slug?.trim() || slugify(name)) : undefined;
  const description = body?.description?.trim() || null;
  const imageKey = body?.image_key !== undefined ? (body.image_key?.trim() || null) : undefined;
  const galleryKeys = Array.isArray(body?.gallery_keys)
    ? JSON.stringify(body?.gallery_keys)
    : typeof body?.gallery_keys === 'string'
      ? body.gallery_keys.trim()
      : undefined;
  const productCode = body?.product_code !== undefined
    ? (body.product_code?.trim() || `PTP-${String(id).padStart(3, '0')}`)
    : undefined;

  try {
    let sql = `UPDATE products SET category_id = ?, name = ?, description = ?, price = ?`;
    const params: Array<string | number | null> = [categoryId, name, description, pricePaise];

    if (slug !== undefined) {
      sql += `, slug = ?`;
      params.push(slug);
    }
    if (productCode !== undefined) {
      sql += `, product_code = ?`;
      params.push(productCode);
    }
    if (imageKey !== undefined) {
      sql += `, image_key = ?`;
      params.push(imageKey);
    }
    if (galleryKeys !== undefined) {
      sql += `, gallery_keys = ?`;
      params.push(galleryKeys);
    }

    sql += ` WHERE id = ?`;
    params.push(id);

    await c.env.DB.prepare(sql).bind(...params).run();
    return c.json({ ok: true, id, slug });
  } catch (err: unknown) {
    const msg = String((err as { message?: string })?.message ?? err);
    if (/unique/i.test(msg)) {
      return c.json({ error: 'A product with this slug already exists' }, 409);
    }
    return c.json({ error: 'Failed to update product' }, 500);
  }
}

export async function handleDeleteProduct(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid product ID' }, 400);
  }

  // Check if product is referenced by order_items
  const refRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS count FROM order_items WHERE product_id = ?`
  )
    .bind(id)
    .first<{ count: number }>();

  if (Number(refRow?.count ?? 0) > 0) {
    return c.json(
      {
        error:
          'Cannot delete product because it has past order history. Please set its stock to 0 to unlist it instead.',
      },
      409
    );
  }

  await c.env.DB.prepare(`DELETE FROM products WHERE id = ?`).bind(id).run();
  return c.json({ ok: true });
}

export async function handlePatchProductStock(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const productId = Number(c.req.param('id'));
  if (!Number.isInteger(productId) || productId <= 0) {
    return c.json({ error: 'Invalid product ID' }, 400);
  }

  const body = (await c.req.json().catch(() => null)) as {
    size?: string;
    stock?: number;
  } | null;

  const size = body?.size?.trim();
  if (!size) {
    return c.json({ error: 'Size is required' }, 400);
  }

  const stock = Number(body?.stock);
  if (!Number.isInteger(stock) || stock < 0) {
    return c.json({ error: 'Stock must be a non-negative whole integer' }, 400);
  }

  await c.env.DB.prepare(
    `INSERT INTO product_sizes (product_id, size, stock)
     VALUES (?, ?, ?)
     ON CONFLICT(product_id, size) DO UPDATE SET stock = excluded.stock`
  )
    .bind(productId, size, stock)
    .run();

  return c.json({ ok: true, product_id: productId, size, stock });
}

export async function handleUpdateProductSizes(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const productId = Number(c.req.param('id'));
  if (!Number.isInteger(productId) || productId <= 0) {
    return c.json({ error: 'Invalid product ID' }, 400);
  }

  const body = (await c.req.json().catch(() => null)) as {
    sizes?: Array<{ size: string; stock: number; remove?: boolean }>;
  } | null;

  if (!Array.isArray(body?.sizes)) {
    return c.json({ error: 'Expected "sizes" array' }, 400);
  }

  const statements: D1PreparedStatement[] = [];

  for (const item of body.sizes) {
    const size = item.size?.trim();
    if (!size) continue;

    if (item.remove === true) {
      statements.push(
        c.env.DB.prepare(
          `DELETE FROM product_sizes WHERE product_id = ? AND size = ?`
        ).bind(productId, size)
      );
    } else {
      const stock = Math.max(0, Math.floor(Number(item.stock) || 0));
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO product_sizes (product_id, size, stock)
           VALUES (?, ?, ?)
           ON CONFLICT(product_id, size) DO UPDATE SET stock = excluded.stock`
        ).bind(productId, size, stock)
      );
    }
  }

  if (statements.length > 0) {
    await c.env.DB.batch(statements);
  }

  const { results: updatedSizes } = await c.env.DB.prepare(
    `SELECT id, size, stock FROM product_sizes WHERE product_id = ? ORDER BY id ASC`
  )
    .bind(productId)
    .all<{ id: number; size: string; stock: number }>();

  return c.json({
    ok: true,
    sizes: (updatedSizes ?? []).map((s) => ({
      ...s,
      stock: Number(s.stock),
    })),
  });
}

// ---------------------------------------------------------------------------
// 6. Orders Management
// ---------------------------------------------------------------------------

export async function handleGetAdminOrders(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const status = c.req.query('status')?.trim();
  const q = c.req.query('q')?.trim();

  let sql = `
    SELECT id, order_ref, customer_name, phone, email, address, city, pincode,
           payment_mode, status, razorpay_order_id, razorpay_payment_id,
           total_amount, cod_advance_required, advance_paid_amount, cod_due_amount,
           shipping_method, shipping_amount,
           delivery_estimate, tracking_note,
           expires_at, stock_released, created_at
    FROM orders
  `;
  const conditions: string[] = [];
  const params: string[] = [];

  if (status && status !== 'all') {
    conditions.push('status = ?');
    params.push(status);
  }

  if (q) {
    conditions.push('(order_ref LIKE ? OR customer_name LIKE ? OR phone LIKE ?)');
    const term = `%${q}%`;
    params.push(term, term, term);
  }

  if (conditions.length > 0) {
    sql += ` WHERE ` + conditions.join(' AND ');
  }

  sql += ` ORDER BY created_at DESC, id DESC LIMIT 100`;

  const { results: orders } = await c.env.DB.prepare(sql)
    .bind(...params)
    .all<{
      id: number;
      order_ref: string;
      customer_name: string;
      phone: string;
      email: string | null;
      address: string;
      city: string;
      pincode: string;
      payment_mode: string;
      status: string;
      razorpay_order_id: string | null;
      razorpay_payment_id: string | null;
      total_amount: number;
      shipping_method: string | null;
      shipping_amount: number | null;
      delivery_estimate: string | null;
      tracking_note: string | null;
      expires_at: string | null;
      stock_released: number;
      created_at: string;
    }>();

  if (!orders || orders.length === 0) {
    return c.json([]);
  }

  // Fetch items for these orders
  const orderIds = orders.map((o) => o.id);
  const placeholders = orderIds.map(() => '?').join(',');

  const { results: itemRows } = await c.env.DB.prepare(
    `SELECT oi.id, oi.order_id, oi.product_id, oi.size, oi.quantity, oi.price,
            p.name AS product_name, p.image_key
     FROM order_items oi
     JOIN products p ON p.id = oi.product_id
     WHERE oi.order_id IN (${placeholders})
     ORDER BY oi.id ASC`
  )
    .bind(...orderIds)
    .all<{
      id: number;
      order_id: number;
      product_id: number;
      size: string;
      quantity: number;
      price: number;
      product_name: string;
      image_key: string | null;
    }>();

  const itemsByOrder = new Map<number, typeof itemRows>();
  for (const item of itemRows ?? []) {
    const list = itemsByOrder.get(item.order_id) || [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  const enriched = orders.map((o) => ({
    ...o,
    total_amount: Number(o.total_amount),
    shipping_method: o.shipping_method || 'standard',
    shipping_amount: Number(o.shipping_amount) || 0,
    stock_released: Number(o.stock_released),
    delivery_estimate: o.delivery_estimate || '5 to 7 business days',
    tracking_note: o.tracking_note || '',
    items: (itemsByOrder.get(o.id) || []).map((i) => ({
      ...i,
      quantity: Number(i.quantity),
      price: Number(i.price),
    })),
  }));

  return c.json(enriched);
}

export async function handleUpdateOrderStatus(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid order ID' }, 400);
  }

  const body = (await c.req.json().catch(() => null)) as {
    status?: string;
    delivery_estimate?: string;
    tracking_note?: string;
  } | null;

  const validStatuses = [
    'awaiting_payment',
    'pending',
    'paid',
    'shipped',
    'delivered',
    'cancelled',
  ];

  const status = body?.status ? body.status.trim() : undefined;
  if (status && !validStatuses.includes(status)) {
    return c.json(
      { error: `Status must be one of: ${validStatuses.join(', ')}` },
      400
    );
  }

  const order = await c.env.DB.prepare(
    `SELECT id, status, stock_released, delivery_estimate, tracking_note FROM orders WHERE id = ? LIMIT 1`
  )
    .bind(id)
    .first<{
      id: number;
      status: string;
      stock_released: number;
      delivery_estimate: string | null;
      tracking_note: string | null;
    }>();

  if (!order) {
    return c.json({ error: 'Order not found' }, 404);
  }

  const deliveryEstimate =
    body?.delivery_estimate !== undefined ? body.delivery_estimate.trim() : undefined;
  const trackingNote =
    body?.tracking_note !== undefined ? body.tracking_note.trim() : undefined;

  // If transitioning to cancelled AND stock has not been released yet:
  if (status === 'cancelled' && order.stock_released === 0) {
    const { results: items } = await c.env.DB.prepare(
      `SELECT product_id, size, quantity FROM order_items WHERE order_id = ?`
    )
      .bind(id)
      .all<{ product_id: number; size: string; quantity: number }>();

    const batchStatements: D1PreparedStatement[] = [
      c.env.DB.prepare(
        `UPDATE orders
         SET status = 'cancelled',
             stock_released = 1,
             delivery_estimate = COALESCE(?, delivery_estimate),
             tracking_note = COALESCE(?, tracking_note)
         WHERE id = ? AND stock_released = 0`
      ).bind(deliveryEstimate ?? null, trackingNote ?? null, id),
    ];

    for (const item of items ?? []) {
      batchStatements.push(
        c.env.DB.prepare(
          `UPDATE product_sizes SET stock = stock + ? WHERE product_id = ? AND size = ?`
        ).bind(item.quantity, item.product_id, item.size)
      );
    }

    await c.env.DB.batch(batchStatements);
    return c.json({
      ok: true,
      status: 'cancelled',
      stock_restored: true,
      delivery_estimate: deliveryEstimate ?? order.delivery_estimate ?? '7 to 15 days',
      tracking_note: trackingNote ?? order.tracking_note ?? '',
    });
  }

  const fieldsToUpdate: string[] = [];
  const params: Array<string | number> = [];

  if (status) {
    fieldsToUpdate.push('status = ?');
    params.push(status);
  }
  if (deliveryEstimate !== undefined) {
    fieldsToUpdate.push('delivery_estimate = ?');
    params.push(deliveryEstimate);
  }
  if (trackingNote !== undefined) {
    fieldsToUpdate.push('tracking_note = ?');
    params.push(trackingNote);
  }

  if (fieldsToUpdate.length > 0) {
    params.push(id);
    await c.env.DB.prepare(
      `UPDATE orders SET ${fieldsToUpdate.join(', ')} WHERE id = ?`
    )
      .bind(...params)
      .run();
  }

  return c.json({
    ok: true,
    status: status || order.status,
    delivery_estimate: deliveryEstimate ?? order.delivery_estimate ?? '7 to 15 days',
    tracking_note: trackingNote ?? order.tracking_note ?? '',
  });
}

// ---------------------------------------------------------------------------
// 7. Site Settings
// ---------------------------------------------------------------------------

export async function handleGetAdminSettings(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const { results } = await c.env.DB.prepare(
    `SELECT key, value FROM site_settings ORDER BY key ASC`
  ).all<{ key: string; value: string }>();

  const settings: Record<string, string> = {};
  for (const row of results ?? []) {
    settings[row.key] = row.value;
  }

  return c.json(settings);
}

export async function handleUpdateAdminSettings(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Expected JSON object of settings' }, 400);
  }

  const ALLOWED_SETTING_KEYS = new Set([
    'brand_name',
    'hero_name',
    'hero_tagline',
    'hero_bio',
    'hero_image_key',
    'contact_email',
    'contact_phone',
    'whatsapp_number',
    'instagram_url',
    'instagram_label',
    'instagram_url_2',
    'instagram_label_2',
    'size_chart_image_key',
    'low_stock_threshold',
    'footer_note',
    'footer_contact',
    'footer_instagram',
    'footer_policies',
    'logo_image_key',
    'cod_advance_paise',
  ]);

  const statements: D1PreparedStatement[] = [];

  for (const [key, value] of Object.entries(body)) {
    if (ALLOWED_SETTING_KEYS.has(key) && value !== undefined && value !== null) {
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO site_settings (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`
        ).bind(key, String(value).trim())
      );
    }
  }

  if (statements.length > 0) {
    await c.env.DB.batch(statements);
  }

  const { results } = await c.env.DB.prepare(
    `SELECT key, value FROM site_settings ORDER BY key ASC`
  ).all<{ key: string; value: string }>();

  const settings: Record<string, string> = {};
  for (const row of results ?? []) {
    settings[row.key] = row.value;
  }

  return c.json({ ok: true, settings });
}

/**
 * GET /api/admin/integrations
 * Inspects environment bindings safely WITHOUT leaking real secret values.
 */
export async function handleGetAdminIntegrations(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const keyId = typeof c.env.RAZORPAY_KEY_ID === 'string' ? c.env.RAZORPAY_KEY_ID.trim() : '';
  const keySecret = typeof c.env.RAZORPAY_KEY_SECRET === 'string' ? c.env.RAZORPAY_KEY_SECRET.trim() : '';
  const webhookSecret = typeof c.env.RAZORPAY_WEBHOOK_SECRET === 'string' ? c.env.RAZORPAY_WEBHOOK_SECRET.trim() : '';

  const keyIdSet = keyId.length > 0;
  const keySecretSet = keySecret.length > 0;
  const webhookSecretSet = webhookSecret.length > 0;

  let razorpayMode: 'live' | 'test' | 'unconfigured' = 'unconfigured';
  if (keyId.startsWith('rzp_live_')) {
    razorpayMode = 'live';
  } else if (keyId.startsWith('rzp_test_')) {
    razorpayMode = 'test';
  }

  const razorpayReady = keyIdSet && keySecretSet && webhookSecretSet;

  // WhatsApp alerts check
  const callmebotKey = typeof c.env.CALLMEBOT_API_KEY === 'string' ? c.env.CALLMEBOT_API_KEY.trim() : '';
  const cloudToken = typeof c.env.WHATSAPP_CLOUD_TOKEN === 'string' ? c.env.WHATSAPP_CLOUD_TOKEN.trim() : '';
  const phoneId = typeof c.env.WHATSAPP_PHONE_NUMBER_ID === 'string' ? c.env.WHATSAPP_PHONE_NUMBER_ID.trim() : '';

  let whatsappProvider: 'callmebot' | 'meta_cloud' | 'unconfigured' = 'unconfigured';
  if (callmebotKey.length > 0) {
    whatsappProvider = 'callmebot';
  } else if (cloudToken.length > 0 && phoneId.length > 0) {
    whatsappProvider = 'meta_cloud';
  }

  const whatsappReady = whatsappProvider !== 'unconfigured';

  // Admin auth check
  const adminHash = typeof c.env.ADMIN_PASSWORD_HASH === 'string' ? c.env.ADMIN_PASSWORD_HASH.trim() : '';
  const passwordConfigured = adminHash.length > 0;

  return c.json({
    razorpay: {
      key_id_set: keyIdSet,
      key_secret_set: keySecretSet,
      webhook_secret_set: webhookSecretSet,
      mode: razorpayMode,
      ready: razorpayReady,
    },
    whatsapp_alerts: {
      provider: whatsappProvider,
      ready: whatsappReady,
    },
    admin_auth: {
      password_configured: passwordConfigured,
    },
  });
}

