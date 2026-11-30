import { Hono } from 'hono';

const settings = new Hono<{ Bindings: { DB: D1Database } }>();

settings.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT key, value FROM site_settings'
  ).all();
  const map: Record<string, string> = {};
  for (const row of results as { key: string; value: string }[]) {
    map[row.key] = row.value;
  }
  return c.json(map);
});

export default settings;