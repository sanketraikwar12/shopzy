/**
 * OpenAPI 3.1 description of the public SHOPZY API.
 *
 * Served at `${API_PREFIX}/openapi.json` (and rendered at `/docs`), so client
 * generators and contract checks have a machine-readable contract without a
 * build step or additional dependency.
 */

const envelope = {
  type: 'object',
  properties: {
    success: { type: 'boolean' },
    data: {},
    meta: { type: 'object', additionalProperties: true },
    error: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        message: { type: 'string' },
        details: {},
      },
    },
  },
  required: ['success'],
} as const;

const errorResponse = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Envelope' } } },
});

const dataResponse = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Envelope' } } },
});

const id = { name: 'id', in: 'path', required: true, schema: { type: 'string', pattern: '^[a-f\\d]{24}$' } } as const;
const slug = { name: 'slug', in: 'path', required: true, schema: { type: 'string' } } as const;

export const openapiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'SHOPZY API',
    version: '1.0.0',
    description:
      'Local business discovery and price comparison. All responses use the `{ success, data, meta, error }` envelope. ' +
      'Authenticated calls send `Authorization: Bearer <accessToken>`; refresh tokens live in an httpOnly cookie.',
  },
  servers: [{ url: '/api/v1', description: 'Current deployment' }],
  tags: [
    { name: 'Auth' },
    { name: 'Shops' },
    { name: 'Reviews' },
    { name: 'Catalog' },
    { name: 'Me' },
    { name: 'Admin' },
    { name: 'System' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      Envelope: envelope,
      ShopCard: {
        type: 'object',
        properties: {
          slug: { type: 'string' },
          name: { type: 'string' },
          category: { type: 'string' },
          rating: { type: 'number' },
          distanceKm: { type: 'number' },
          priceRange: {
            type: 'object',
            properties: { min: { type: 'number' }, max: { type: 'number' } },
          },
          isOpenNow: { type: 'boolean' },
        },
      },
      SearchMeta: {
        type: 'object',
        properties: {
          page: { type: 'integer' },
          limit: { type: 'integer' },
          total: { type: 'integer' },
          totalPages: { type: 'integer' },
          totalIsExact: { type: 'boolean', description: 'False when `openNow` hit the candidate cap.' },
          tookMs: { type: 'number' },
          facets: { type: 'object', additionalProperties: true },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: { tags: ['System'], summary: 'Liveness', responses: { 200: dataResponse('Process is up') } },
    },
    '/ready': {
      get: {
        tags: ['System'],
        summary: 'Readiness (database reachable)',
        responses: { 200: dataResponse('Ready'), 503: errorResponse('Not ready') },
      },
    },
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Create an account and issue tokens',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'password', 'phone'],
                properties: {
                  name: { type: 'string' },
                  email: { type: 'string', format: 'email' },
                  phone: { type: 'string' },
                  password: { type: 'string', minLength: 8 },
                  role: { type: 'string', enum: ['user', 'owner'] },
                },
              },
            },
          },
        },
        responses: {
          201: dataResponse('Account created'),
          409: errorResponse('Email or phone already registered'),
          422: errorResponse('Validation failed'),
          429: errorResponse('Rate limited'),
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Password sign-in',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['password'],
                properties: {
                  email: { type: 'string' },
                  phone: { type: 'string' },
                  password: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { 200: dataResponse('Tokens issued'), 401: errorResponse('Invalid credentials'), 429: errorResponse('Rate limited') },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate the refresh cookie',
        responses: { 200: dataResponse('New access token'), 401: errorResponse('Refresh rejected') },
      },
    },
    '/auth/logout': {
      post: { tags: ['Auth'], summary: 'Revoke the current session', responses: { 200: dataResponse('Logged out') } },
    },
    '/auth/me': {
      get: { tags: ['Auth'], summary: 'Current user', security: [{ bearerAuth: [] }], responses: { 200: dataResponse('Profile'), 401: errorResponse('Unauthenticated') } },
    },
    '/shops': {
      get: {
        tags: ['Shops'],
        summary: 'Search and browse shops',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string', maxLength: 100 } },
          { name: 'lat', in: 'query', schema: { type: 'number' } },
          { name: 'lng', in: 'query', schema: { type: 'number' } },
          { name: 'radius', in: 'query', schema: { type: 'number', default: 5 } },
          { name: 'category', in: 'query', schema: { type: 'string' } },
          { name: 'city', in: 'query', schema: { type: 'string' } },
          { name: 'openNow', in: 'query', schema: { type: 'boolean' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['relevance', 'distance', 'rating', 'price_low', 'price_high', 'popularity', 'newest'] } },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
        ],
        responses: {
          200: {
            description: 'Page of shops',
            content: {
              'application/json': {
                schema: {
                  allOf: [
                    { $ref: '#/components/schemas/Envelope' },
                    {
                      type: 'object',
                      properties: {
                        data: { type: 'array', items: { $ref: '#/components/schemas/ShopCard' } },
                        meta: { $ref: '#/components/schemas/SearchMeta' },
                      },
                    },
                  ],
                },
              },
            },
          },
          422: errorResponse('Validation failed'),
        },
      },
      post: {
        tags: ['Shops'],
        summary: 'Create a shop (owner)',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'Idempotency-Key',
            in: 'header',
            required: false,
            schema: { type: 'string' },
            description: 'Replays the original 2xx response for 24h when the same key is retried.',
          },
        ],
        responses: {
          201: dataResponse('Shop created'),
          401: errorResponse('Unauthenticated'),
          409: errorResponse('Duplicate or in-progress idempotent request'),
        },
      },
    },
    '/shops/suggest': {
      get: { tags: ['Shops'], summary: 'Autocomplete', parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }], responses: { 200: dataResponse('Suggestions') } },
    },
    '/shops/compare': {
      get: {
        tags: ['Shops'],
        summary: 'Compare item prices across shops',
        parameters: [
          { name: 'item', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'catalogId', in: 'query', schema: { type: 'string' } },
        ],
        responses: { 200: dataResponse('Price rows and stats') },
      },
    },
    '/shops/{slug}': {
      get: { tags: ['Shops'], summary: 'Shop detail', parameters: [slug], responses: { 200: dataResponse('Shop detail'), 404: errorResponse('Not found') } },
    },
    '/shops/{id}/reviews': {
      post: {
        tags: ['Reviews'],
        summary: 'Create a review',
        security: [{ bearerAuth: [] }],
        parameters: [id],
        responses: { 201: dataResponse('Review created'), 401: errorResponse('Unauthenticated'), 409: errorResponse('Already reviewed') },
      },
    },
    '/reviews/{id}/helpful': {
      post: { tags: ['Reviews'], summary: 'Mark a review helpful', security: [{ bearerAuth: [] }], parameters: [id], responses: { 200: dataResponse('Marked') } },
    },
    '/categories': {
      get: { tags: ['Catalog'], summary: 'List categories', responses: { 200: dataResponse('Categories') } },
    },
    '/catalog': {
      get: { tags: ['Catalog'], summary: 'Search the product catalog', parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }], responses: { 200: dataResponse('Catalog entries') } },
    },
    '/me/saved-shops': {
      get: { tags: ['Me'], summary: 'Saved shops', security: [{ bearerAuth: [] }], responses: { 200: dataResponse('Saved shops') } },
    },
    '/me/search-history': {
      get: { tags: ['Me'], summary: 'Recent searches', security: [{ bearerAuth: [] }], responses: { 200: dataResponse('History') } },
      delete: { tags: ['Me'], summary: 'Clear search history', security: [{ bearerAuth: [] }], responses: { 200: dataResponse('Cleared') } },
    },
    '/admin/dashboard': {
      get: { tags: ['Admin'], summary: 'Admin dashboard', security: [{ bearerAuth: [] }], responses: { 200: dataResponse('Dashboard'), 403: errorResponse('Forbidden') } },
    },
  },
} as const;

/** Minimal self-contained renderer: no CDN, so it works in air-gapped deploys. */
export const docsHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SHOPZY API reference</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 15px/1.55 ui-sans-serif, system-ui, sans-serif; margin: 0 auto; max-width: 980px; padding: 24px; }
  h1 { font-size: 1.6rem; margin: 0 0 4px; }
  p.sub { margin: 0 0 24px; opacity: .7; }
  .op { border: 1px solid rgba(127,127,127,.35); border-radius: 10px; padding: 12px 14px; margin-bottom: 10px; }
  .row { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
  .method { font-weight: 700; font-size: .8rem; padding: 2px 8px; border-radius: 999px; background: #2563eb; color: #fff; }
  .method.post, .method.put, .method.patch, .method.delete { background: #b45309; }
  .path { font-family: ui-monospace, monospace; font-weight: 600; }
  .summary { opacity: .8; margin-top: 4px; }
  .tag { font-size: .72rem; text-transform: uppercase; letter-spacing: .04em; opacity: .6; }
</style>
</head>
<body>
<h1>SHOPZY API reference</h1>
<p class="sub">Generated from the live OpenAPI description. Machine-readable spec: <a href="openapi.json">openapi.json</a></p>
<div id="app">Loading…</div>
<script>
fetch('openapi.json').then(function (r) { return r.json(); }).then(function (spec) {
  var app = document.getElementById('app');
  app.textContent = '';
  var paths = spec.paths || {};
  Object.keys(paths).sort().forEach(function (path) {
    Object.keys(paths[path]).forEach(function (method) {
      var op = paths[path][method];
      var card = document.createElement('div');
      card.className = 'op';
      var row = document.createElement('div');
      row.className = 'row';
      var m = document.createElement('span');
      m.className = 'method ' + method;
      m.textContent = method.toUpperCase();
      var p = document.createElement('span');
      p.className = 'path';
      p.textContent = spec.servers && spec.servers[0] ? spec.servers[0].url + path : path;
      var t = document.createElement('span');
      t.className = 'tag';
      t.textContent = (op.tags || []).join(', ');
      row.appendChild(m); row.appendChild(p); row.appendChild(t);
      card.appendChild(row);
      if (op.summary) {
        var s = document.createElement('div');
        s.className = 'summary';
        s.textContent = op.summary;
        card.appendChild(s);
      }
      app.appendChild(card);
    });
  });
}).catch(function () {
  document.getElementById('app').textContent = 'Unable to load the API description.';
});
</script>
</body>
</html>`;
