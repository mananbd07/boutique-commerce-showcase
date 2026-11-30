import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import {
  handleCheckout,
  handleRazorpayWebhook,
  handleGetOrder,
  releaseExpiredOrders,
} from './handlers/checkout';
import {
  handleGetReviews,
  handleCreateReview,
  handleUploadReviewMedia,
  handleGetAdminReviews,
  handleDeleteAdminReview,
} from './handlers/reviews';
import {
  handleCustomerSignup,
  handleCustomerLogin,
  handleCustomerLogout,
  handleCustomerMe,
  handleGetCustomerOrders,
} from './handlers/customer';
import {
  handleAdminLogin,
  handleAdminLogout,
  handleAdminMe,
  handleGetDashboard,
  handleUploadImage,
  handleGetCategories,
  handleCreateCategory,
  handleUpdateCategory,
  handleDeleteCategory,
  handleGetProducts,
  handleCreateProduct,
  handleUpdateProduct,
  handleDeleteProduct,
  handlePatchProductStock,
  handleUpdateProductSizes,
  handleGetAdminOrders,
  handleUpdateOrderStatus,
  handleGetAdminSettings,
  handleUpdateAdminSettings,
  handleGetAdminIntegrations,
} from './handlers/admin';

export type Bindings = {
  DB: D1Database;
  BUCKET: R2Bucket;
  ASSETS: Fetcher;
  DEV_R2_PUBLIC_URL?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  ADMIN_PASSWORD_HASH?: string;
  CALLMEBOT_API_KEY?: string;
  WHATSAPP_CLOUD_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
};

type AppContext = Context<{ Bindings: Bindings }>;

type SettingRow = {
  key: string;
  value: string;
};

type CategoryRow = {
  id: number;
  name: string;
  slug: string;
  sort_order?: number;
  image_key: string | null;
  gallery_keys?: string | null;
};

type ProductRow = {
  id: number;
  name: string;
  slug: string;
  product_code?: string | null;
  price: number;
  image_key: string | null;
  gallery_keys?: string | null;
  total_stock: number | string | null;
};

type ProductDetailRow = {
  id: number;
  name: string;
  slug: string;
  product_code?: string | null;
  description: string | null;
  price: number;
  image_key: string | null;
  gallery_keys: string | null;
};

type SizeRow = {
  size: string;
  stock: number;
};

const app = new Hono<{ Bindings: Bindings }>();

const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
};

function inferContentType(key: string): string {
  const extension = key.toLowerCase().split('.').pop() ?? '';
  return CONTENT_TYPES[extension] ?? 'application/octet-stream';
}

function parseImageKeys(raw: string | null | undefined): string[] {
  if (!raw) return [];

  const value = raw.trim();
  if (!value) return [];

  if (value.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim());
      }
    } catch {
      // Fall through to comma-separated parsing.
    }
  }

  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeImageKey(raw: string): string {
  let key = raw.trim().replace(/^\/+/, '');

  try {
    key = decodeURIComponent(key);
  } catch {
    // Keep the original key when it contains malformed escape sequences.
  }

  return key;
}

async function serveImage(c: AppContext): Promise<Response> {
  const key = normalizeImageKey(c.req.param('key') ?? '');

  if (!key) {
    return c.json({ error: 'Image key is required' }, 400);
  }

  const object = await c.env.BUCKET.get(key);

  if (object) {
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set('content-type', object.httpMetadata?.contentType || inferContentType(key));
    headers.set('etag', object.httpEtag);
    headers.set('cache-control', 'public, max-age=31536000, immutable');
    headers.set('x-content-type-options', 'nosniff');
    headers.set('content-length', String(object.size));

    return new Response(object.body, { headers });
  }

  const publicBaseUrl = c.env.DEV_R2_PUBLIC_URL?.trim().replace(/\/+$/, '');

  if (publicBaseUrl) {
    const encodedKey = key
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');

    try {
      const fallbackResponse = await fetch(`${publicBaseUrl}/${encodedKey}`);

      if (fallbackResponse.ok) {
        const headers = new Headers();
        headers.set(
          'content-type',
          fallbackResponse.headers.get('content-type') || inferContentType(key)
        );
        headers.set('cache-control', 'public, max-age=31536000, immutable');
        headers.set('x-content-type-options', 'nosniff');

        const etag = fallbackResponse.headers.get('etag');
        if (etag) headers.set('etag', etag);

        const contentLength = fallbackResponse.headers.get('content-length');
        if (contentLength) headers.set('content-length', contentLength);

        return new Response(fallbackResponse.body, { headers });
      }

      console.warn(`[images] Fallback miss (${fallbackResponse.status}) for ${key}`);
    } catch (error) {
      console.warn(`[images] Fallback fetch failed for ${key}`, error);
    }
  }

  return c.json({ error: 'Image not found' }, 404);
}

app.use(
  '/api/*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'x-razorpay-signature'],
    maxAge: 86400,
  })
);

// ---------------------------------------------------------------------------
// Health check
// ---------------------------------------------------------------------------
app.get('/api/health', (c) => {
  return c.json({ ok: true, service: 'boutique-api' });
});

// ---------------------------------------------------------------------------
// Site settings (hero + footer)
// ---------------------------------------------------------------------------
app.get('/api/settings', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT key, value FROM site_settings ORDER BY key ASC'
  ).all<SettingRow>();

  const settings: Record<string, string> = {};
  for (const row of results ?? []) {
    settings[row.key] = row.value;
  }

  return c.json(settings);
});

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------
app.get('/api/categories', async (c) => {
  const { results: categories } = await c.env.DB.prepare(
    `SELECT
       c.id,
       c.name,
       c.slug,
       c.sort_order,
       c.gallery_keys,
       COALESCE(
         NULLIF(TRIM(c.image_key), ''),
         (
           SELECT p.image_key
           FROM products p
           WHERE p.category_id = c.id
             AND p.image_key IS NOT NULL
             AND TRIM(p.image_key) != ''
           ORDER BY p.id ASC
           LIMIT 1
         )
       ) AS image_key
     FROM categories c
     ORDER BY c.sort_order ASC, c.id ASC`
  ).all<CategoryRow>();

  // Fetch product image keys per category for fallback hover preview cycling
  const { results: productImages } = await c.env.DB.prepare(
    `SELECT category_id, image_key FROM products
     WHERE image_key IS NOT NULL AND TRIM(image_key) != ''
     ORDER BY id ASC`
  ).all<{ category_id: number; image_key: string }>();

  const productImagesByCategory = new Map<number, string[]>();
  for (const row of productImages ?? []) {
    const list = productImagesByCategory.get(row.category_id) || [];
    if (!list.includes(row.image_key)) {
      list.push(row.image_key);
    }
    productImagesByCategory.set(row.category_id, list);
  }

  const categoryList = (categories ?? []).map((cat) => {
    const primary = cat.image_key ? [cat.image_key] : [];
    const gallery = parseImageKeys(cat.gallery_keys);
    const combined = Array.from(new Set([...primary, ...gallery]));

    // If fewer than 2 images, append product image_keys from this category
    if (combined.length < 2) {
      const prodImgs = productImagesByCategory.get(cat.id) || [];
      for (const pImg of prodImgs) {
        if (!combined.includes(pImg)) {
          combined.push(pImg);
          if (combined.length >= 4) break;
        }
      }
    }

    return {
      id: cat.id,
      name: cat.name,
      slug: cat.slug,
      sort_order: cat.sort_order,
      image_key: cat.image_key,
      gallery_keys: gallery,
      images: combined,
    };
  });

  return c.json(categoryList);
});

// ---------------------------------------------------------------------------
// Product list (optionally filtered by category slug/id or search term q)
// ---------------------------------------------------------------------------
app.get('/api/products', async (c) => {
  const categorySlug = c.req.query('category')?.trim();
  const categoryId = c.req.query('category_id')?.trim();
  const q = c.req.query('q')?.trim();

  let sql = `
    SELECT p.id, p.name, p.slug, p.product_code, p.price, p.image_key, p.gallery_keys,
           COALESCE(SUM(ps.stock), 0) AS total_stock
    FROM products p
    LEFT JOIN product_sizes ps ON ps.product_id = p.id
  `;
  const conditions: string[] = [];
  const params: string[] = [];

  if (categoryId && /^\d+$/.test(categoryId)) {
    conditions.push('p.category_id = ?');
    params.push(categoryId);
  } else if (categorySlug) {
    conditions.push('p.category_id = (SELECT id FROM categories WHERE slug = ?)');
    params.push(categorySlug);
  }

  if (q) {
    conditions.push('(p.name LIKE ? OR p.product_code LIKE ? OR p.slug LIKE ? OR CAST(p.id AS TEXT) LIKE ?)');
    const term = `%${q}%`;
    params.push(term, term, term, term);
  }

  if (conditions.length > 0) {
    sql += ' WHERE ' + conditions.join(' AND ');
  }

  sql += ' GROUP BY p.id ORDER BY p.created_at DESC, p.id DESC';

  const { results } = await c.env.DB.prepare(sql)
    .bind(...params)
    .all<ProductRow>();

  const products = (results ?? []).map((product) => {
    const primary = parseImageKeys(product.image_key);
    const gallery = parseImageKeys(product.gallery_keys);
    const images = Array.from(new Set([...primary, ...gallery]));
    const code = product.product_code || `PTP-${String(product.id).padStart(3, '0')}`;

    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      product_code: code,
      price: product.price,
      image_key: product.image_key,
      total_stock: Number(product.total_stock) || 0,
      images: images.length > 0 ? images : [product.image_key].filter(Boolean),
    };
  });

  return c.json(products);
});

// ---------------------------------------------------------------------------
// Single product with per-size stock (accepts slug, code, or numeric id)
// Combines image_key (first) with any additional unique gallery_keys
// ---------------------------------------------------------------------------
app.get('/api/products/:slug', async (c) => {
  const identifier = c.req.param('slug').trim();
  const numericId = /^\d+$/.test(identifier) ? Number(identifier) : null;

  const product =
    numericId !== null
      ? await c.env.DB.prepare(
          'SELECT id, name, slug, product_code, description, price, image_key, gallery_keys FROM products WHERE id = ? LIMIT 1'
        )
          .bind(numericId)
          .first<ProductDetailRow>()
      : await c.env.DB.prepare(
          'SELECT id, name, slug, product_code, description, price, image_key, gallery_keys FROM products WHERE slug = ? OR product_code = ? LIMIT 1'
        )
          .bind(identifier, identifier)
          .first<ProductDetailRow>();

  if (!product) {
    return c.json({ error: 'Product not found' }, 404);
  }

  const { results: sizeResults } = await c.env.DB.prepare(
    'SELECT size, stock FROM product_sizes WHERE product_id = ? ORDER BY id ASC'
  )
    .bind(product.id)
    .all<SizeRow>();

  const sizes = (sizeResults ?? []).map((size) => ({
    size: String(size.size),
    stock: Number(size.stock) || 0,
  }));

  const totalStock = sizes.reduce((total, size) => total + size.stock, 0);

  // Combine image_key (primary) with gallery_keys
  const primaryImages = parseImageKeys(product.image_key);
  const galleryImages = parseImageKeys(product.gallery_keys);
  const images = Array.from(new Set([...primaryImages, ...galleryImages]));
  const code = product.product_code || `PTP-${String(product.id).padStart(3, '0')}`;

  return c.json({
    id: product.id,
    name: product.name,
    slug: product.slug,
    product_code: code,
    description: product.description,
    price: product.price,
    image_key: product.image_key,
    images,
    total_stock: totalStock,
    sizes,
  });
});

// ---------------------------------------------------------------------------
// Customer Auth & Portal Endpoints (Phase 7)
// ---------------------------------------------------------------------------
app.post('/api/auth/signup', handleCustomerSignup);
app.post('/api/auth/login', handleCustomerLogin);
app.post('/api/auth/logout', handleCustomerLogout);
app.get('/api/auth/me', handleCustomerMe);
app.get('/api/customer/orders', handleGetCustomerOrders);

// ---------------------------------------------------------------------------
// Checkout, Razorpay Webhooks & Order Status (Phase 2)
// ---------------------------------------------------------------------------
app.post('/api/checkout', handleCheckout);
app.post('/api/webhooks/razorpay', handleRazorpayWebhook);
app.get('/api/orders/:orderRef', handleGetOrder);

// ---------------------------------------------------------------------------
// Customer Reviews (Phase 5 & 7)
// ---------------------------------------------------------------------------
app.get('/api/reviews', handleGetReviews);
app.post('/api/reviews', handleCreateReview);
app.post('/api/reviews/upload', handleUploadReviewMedia);
app.get('/api/admin/reviews', handleGetAdminReviews);
app.delete('/api/admin/reviews/:id', handleDeleteAdminReview);

// ---------------------------------------------------------------------------
// Admin API Endpoints (Phase 3)
// ---------------------------------------------------------------------------
// Auth
app.post('/api/admin/login', handleAdminLogin);
app.post('/api/admin/logout', handleAdminLogout);
app.get('/api/admin/me', handleAdminMe);

// Dashboard
app.get('/api/admin/dashboard', handleGetDashboard);

// Uploads
app.post('/api/admin/upload', handleUploadImage);

// Categories
app.get('/api/admin/categories', handleGetCategories);
app.post('/api/admin/categories', handleCreateCategory);
app.put('/api/admin/categories/:id', handleUpdateCategory);
app.delete('/api/admin/categories/:id', handleDeleteCategory);

// Products & Sizes
app.get('/api/admin/products', handleGetProducts);
app.post('/api/admin/products', handleCreateProduct);
app.put('/api/admin/products/:id', handleUpdateProduct);
app.delete('/api/admin/products/:id', handleDeleteProduct);
app.patch('/api/admin/products/:id/stock', handlePatchProductStock);
app.put('/api/admin/products/:id/sizes', handleUpdateProductSizes);

// Orders
app.get('/api/admin/orders', handleGetAdminOrders);
app.patch('/api/admin/orders/:id/status', handleUpdateOrderStatus);

// Site Settings
app.get('/api/admin/settings', handleGetAdminSettings);
app.put('/api/admin/settings', handleUpdateAdminSettings);

// Integrations Status
app.get('/api/admin/integrations', handleGetAdminIntegrations);

// ---------------------------------------------------------------------------
// Admin & Account UI Routing (serve /admin and /account cleanly)
// ---------------------------------------------------------------------------
app.get('/admin', (c) => {
  return c.env.ASSETS.fetch(new Request(new URL('/admin/index.html', c.req.url)));
});
app.get('/admin/', (c) => {
  return c.env.ASSETS.fetch(new Request(new URL('/admin/index.html', c.req.url)));
});
app.get('/account', (c) => {
  return c.env.ASSETS.fetch(new Request(new URL('/account.html', c.req.url)));
});
app.get('/account/', (c) => {
  return c.env.ASSETS.fetch(new Request(new URL('/account.html', c.req.url)));
});

// ---------------------------------------------------------------------------
// R2 image serving
// Primary path: /images/<raw-key>
// Backwards-compatible alias: /api/images/<raw-key>
// ---------------------------------------------------------------------------
app.get('/images/:key{.+}', serveImage);
app.get('/api/images/:key{.+}', serveImage);

// ---------------------------------------------------------------------------
// API 404 + global error handling (always JSON for /api/*)
// ---------------------------------------------------------------------------
app.notFound((c) => {
  if (c.req.path === '/api' || c.req.path.startsWith('/api/')) {
    return c.json({ error: 'Not found' }, 404);
  }

  return c.text('Not found', 404);
});

app.onError((error, c) => {
  console.error(`[api] ${c.req.method} ${c.req.path} failed`, error);
  return c.json({ error: 'Internal Server Error' }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Bindings, ctx: ExecutionContext) {
    ctx.waitUntil(releaseExpiredOrders(env.DB));
  },
};
