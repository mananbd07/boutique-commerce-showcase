import type { Context } from 'hono';
import type { Bindings } from '../index';
import { requireAdmin, getClientIpHash, generateTokenHex } from '../lib/auth';

type AppContext = Context<{ Bindings: Bindings }>;

export interface ReviewRow {
  id: number;
  reviewer_name: string;
  rating: number;
  comment: string;
  order_ref: string | null;
  product_id: number | null;
  is_verified: number;
  media_keys: string | null;
  created_at: string;
}

// In-memory rate limiting map for reviews: ipHash -> array of timestamps
const reviewSubmissions = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_SUBMISSIONS_PER_WINDOW = 5;

function isSpam(ipHash: string): boolean {
  const now = Date.now();
  const history = reviewSubmissions.get(ipHash) ?? [];
  const recent = history.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);

  if (recent.length >= MAX_SUBMISSIONS_PER_WINDOW) {
    return true;
  }

  recent.push(now);
  reviewSubmissions.set(ipHash, recent);
  return false;
}

// Rate limiting map for review media uploads: ipHash -> array of timestamps
const reviewUploads = new Map<string, number[]>();
const MAX_UPLOADS_PER_WINDOW = 15;

function isUploadSpam(ipHash: string): boolean {
  const now = Date.now();
  const history = reviewUploads.get(ipHash) ?? [];
  const recent = history.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);

  if (recent.length >= MAX_UPLOADS_PER_WINDOW) {
    return true;
  }

  recent.push(now);
  reviewUploads.set(ipHash, recent);
  return false;
}

export function parseReviewMedia(rawMediaKeys: string | null | undefined): Array<{
  key: string;
  url: string;
  media_type: 'image' | 'video';
}> {
  if (!rawMediaKeys) return [];
  try {
    const parsed = JSON.parse(rawMediaKeys);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
        .map((k) => {
          const key = k.trim();
          const isVideo = /\.(mp4|webm)$/i.test(key);
          return {
            key,
            url: `/images/${key}`,
            media_type: isVideo ? ('video' as const) : ('image' as const),
          };
        });
    }
  } catch {
    // Ignore invalid JSON
  }
  return [];
}

/**
 * POST /api/reviews/upload
 * Public rate-limited upload endpoint (max 15 uploads per IP per 15 min).
 * Supports images up to 5MB and videos up to 12MB.
 */
export async function handleUploadReviewMedia(c: AppContext): Promise<Response> {
  const ipHash = await getClientIpHash(c);
  if (isUploadSpam(ipHash)) {
    return c.json(
      { error: 'Upload limit reached (15 uploads per 15 minutes). Please try again later.' },
      429
    );
  }

  const formData = await c.req.formData().catch(() => null);
  if (!formData) {
    return c.json({ error: 'Expected multipart/form-data request' }, 400);
  }

  const file = formData.get('file');
  if (!file || !(file instanceof File)) {
    return c.json({ error: 'Form field "file" is required' }, 400);
  }

  const mimeType = (file.type || '').toLowerCase();
  const ALLOWED_IMAGES: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/avif': 'avif',
  };
  const ALLOWED_VIDEOS: Record<string, string> = {
    'video/mp4': 'mp4',
    'video/webm': 'webm',
  };

  const isImage = Boolean(ALLOWED_IMAGES[mimeType]);
  const isVideo = Boolean(ALLOWED_VIDEOS[mimeType]);

  if (!isImage && !isVideo) {
    return c.json(
      {
        error:
          'Unsupported file type. Only JPG, PNG, WebP, AVIF images and MP4, WebM videos are allowed.',
      },
      400
    );
  }

  const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5MB
  const MAX_VIDEO_SIZE = 12 * 1024 * 1024; // 12MB

  if (isImage && file.size > MAX_IMAGE_SIZE) {
    return c.json({ error: 'Image file size must not exceed 5MB' }, 400);
  }

  if (isVideo && file.size > MAX_VIDEO_SIZE) {
    return c.json({ error: 'Video file size must not exceed 12MB' }, 400);
  }

  const ext = (isImage ? ALLOWED_IMAGES[mimeType] : ALLOWED_VIDEOS[mimeType]) || 'bin';
  const randomHex = generateTokenHex().slice(0, 16);
  const key = `reviews/${Date.now()}-${randomHex}.${ext}`;

  const arrayBuffer = await file.arrayBuffer();
  await c.env.BUCKET.put(key, arrayBuffer, {
    httpMetadata: {
      contentType: file.type,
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

/**
 * GET /api/reviews
 * Returns public reviews, average rating, and count.
 */
export async function handleGetReviews(c: AppContext): Promise<Response> {
  const { results: reviews } = await c.env.DB.prepare(
    `SELECT id, reviewer_name, rating, comment, order_ref, product_id, is_verified, media_keys, created_at
     FROM reviews
     ORDER BY created_at DESC
     LIMIT 50`
  ).all<ReviewRow>();

  const list = reviews ?? [];
  const totalCount = list.length;
  let averageRating = 0;

  if (totalCount > 0) {
    const sum = list.reduce((acc, r) => acc + (Number(r.rating) || 0), 0);
    averageRating = Math.round((sum / totalCount) * 10) / 10;
  }

  return c.json({
    average_rating: averageRating,
    total_count: totalCount,
    reviews: list.map((r) => ({
      id: r.id,
      reviewer_name: r.reviewer_name,
      rating: Number(r.rating),
      comment: r.comment,
      order_ref: r.order_ref,
      product_id: r.product_id,
      is_verified: Number(r.is_verified) === 1,
      media_keys: r.media_keys,
      media: parseReviewMedia(r.media_keys),
      created_at: r.created_at,
    })),
  });
}

/**
 * POST /api/reviews
 * Submits a new customer review with optional photos/videos.
 */
export async function handleCreateReview(c: AppContext): Promise<Response> {
  const ipHash = await getClientIpHash(c);
  if (isSpam(ipHash)) {
    return c.json(
      { error: 'You have submitted too many reviews recently. Please try again later.' },
      429
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  const reviewerName = String(body.reviewer_name ?? '').trim();
  const rawRating = Number(body.rating);
  const comment = String(body.comment ?? '').trim();
  const rawOrderRef = body.order_ref ? String(body.order_ref).trim() : null;
  const rawProductId = body.product_id ? Number(body.product_id) : null;

  if (!reviewerName || reviewerName.length < 2 || reviewerName.length > 60) {
    return c.json({ error: 'Name must be between 2 and 60 characters.' }, 400);
  }

  if (!Number.isInteger(rawRating) || rawRating < 1 || rawRating > 5) {
    return c.json({ error: 'Rating must be an integer between 1 and 5.' }, 400);
  }

  if (!comment || comment.length < 5 || comment.length > 600) {
    return c.json({ error: 'Comment must be between 5 and 600 characters.' }, 400);
  }

  // Validate optional media_keys
  const rawMedia = Array.isArray(body.media_keys) ? body.media_keys : [];
  const validMediaKeys = rawMedia
    .filter((k): k is string => typeof k === 'string' && k.trim().startsWith('reviews/'))
    .map((k) => k.trim())
    .slice(0, 3);
  const mediaKeysJson = JSON.stringify(validMediaKeys);

  let isVerified = 0;
  let verifiedOrderRef: string | null = null;

  if (rawOrderRef) {
    const existingOrder = await c.env.DB.prepare(
      `SELECT id, order_ref FROM orders WHERE order_ref = ? LIMIT 1`
    )
      .bind(rawOrderRef)
      .first<{ id: number; order_ref: string }>();

    if (existingOrder) {
      isVerified = 1;
      verifiedOrderRef = existingOrder.order_ref;
    }
  }

  let productId: number | null = null;
  if (rawProductId && Number.isInteger(rawProductId) && rawProductId > 0) {
    const product = await c.env.DB.prepare(
      `SELECT id FROM products WHERE id = ? LIMIT 1`
    )
      .bind(rawProductId)
      .first<{ id: number }>();
    if (product) {
      productId = product.id;
    }
  }

  const insertRes = await c.env.DB.prepare(
    `INSERT INTO reviews (reviewer_name, rating, comment, order_ref, product_id, is_verified, media_keys, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
  )
    .bind(reviewerName, rawRating, comment, verifiedOrderRef, productId, isVerified, mediaKeysJson)
    .run();

  const newId = insertRes.meta?.last_row_id;
  const createdReview = await c.env.DB.prepare(
    `SELECT id, reviewer_name, rating, comment, order_ref, product_id, is_verified, media_keys, created_at
     FROM reviews WHERE id = ? LIMIT 1`
  )
    .bind(newId)
    .first<ReviewRow>();

  return c.json(
    {
      ok: true,
      review: createdReview
        ? {
            id: createdReview.id,
            reviewer_name: createdReview.reviewer_name,
            rating: Number(createdReview.rating),
            comment: createdReview.comment,
            order_ref: createdReview.order_ref,
            product_id: createdReview.product_id,
            is_verified: Number(createdReview.is_verified) === 1,
            media_keys: createdReview.media_keys,
            media: parseReviewMedia(createdReview.media_keys),
            created_at: createdReview.created_at,
          }
        : null,
    },
    201
  );
}

/**
 * GET /api/admin/reviews
 * Admin endpoint to list all reviews.
 */
export async function handleGetAdminReviews(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const { results: reviews } = await c.env.DB.prepare(
    `SELECT id, reviewer_name, rating, comment, order_ref, product_id, is_verified, media_keys, created_at
     FROM reviews
     ORDER BY created_at DESC`
  ).all<ReviewRow>();

  const list = (reviews ?? []).map((r) => ({
    id: r.id,
    reviewer_name: r.reviewer_name,
    rating: Number(r.rating),
    comment: r.comment,
    order_ref: r.order_ref,
    product_id: r.product_id,
    is_verified: Number(r.is_verified) === 1,
    media_keys: r.media_keys,
    media: parseReviewMedia(r.media_keys),
    created_at: r.created_at,
  }));

  return c.json(list);
}

/**
 * DELETE /api/admin/reviews/:id
 * Admin endpoint to delete a review.
 */
export async function handleDeleteAdminReview(c: AppContext): Promise<Response> {
  if (!(await requireAdmin(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const id = Number(c.req.param('id'));
  if (!id || !Number.isInteger(id)) {
    return c.json({ error: 'Invalid review ID' }, 400);
  }

  await c.env.DB.prepare(`DELETE FROM reviews WHERE id = ?`).bind(id).run();
  return c.json({ ok: true, deleted_id: id });
}
