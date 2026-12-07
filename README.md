# SHOPZY

[![CI Pipeline](https://github.com/sanketraikwar12/shopzy/actions/workflows/ci.yml/badge.svg)](https://github.com/sanketraikwar12/shopzy/actions)
![Node Version](https://img.shields.io/badge/node-%3E%3D20-brightgreen)
![TypeScript](https://img.shields.io/badge/typescript-5.7-blue)
![React](https://img.shields.io/badge/react-18-cyan)
![Express](https://img.shields.io/badge/express-4.21-black)
![MongoDB](https://img.shields.io/badge/mongodb-2dsphere-green)
![Redis](https://img.shields.io/badge/redis-caching-red)
![Tests](https://img.shields.io/badge/tests-API%20%2B%20browser-blue)
![License](https://img.shields.io/badge/license-MIT-blue)

**Hyperlocal business discovery & owner-listed price comparison for Bhopal.**
Find shops near you, compare what they actually charge for the same item, check live opening hours, and navigate in one tap.

Price comparison now uses a shared catalog with exact brand, size and service
specifications, owner confirmation dates, and customer price reports. See
[the feature and launch guide](LAUNCH.md) for migration behavior, Twilio/Resend/
Cloudinary configuration, and the browser test workflow.

Built as a production-grade application: TypeScript end to end, 2dsphere geospatial indexing on MongoDB,
dual-token JWT authentication with silent refresh rotation, strict RBAC, Redis-backed caching and rate limiting, containerised with Docker and CI-gated.

---

## Table of contents

- [Quick start](#quick-start)
- [What's implemented](#whats-implemented)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Project layout](#project-layout)
- [Configuration](#configuration)
- [API reference](#api-reference)
- [Data model](#data-model)
- [Search engine](#search-engine)
- [Security](#security)
- [Performance](#performance)
- [Testing](#testing)
- [Deployment](#deployment)
- [Scaling path](#scaling-path)
- [Project report material](#project-report-material)

---

## Quick start

**Requirements:** Node.js 22.13+ on the 22 LTS line, or Node.js 24 LTS. No local MongoDB or Docker is needed for development.

```bash
npm install
npm run dev
```

That starts:

| Service | URL |
| --- | --- |
| Web app | http://localhost:5173 |
| API | http://localhost:4000/api/v1 |
| Health check | http://localhost:4000/api/v1/health |

**How it works with no database installed:** when `MONGODB_URI` is unset outside production, the API boots an
in-memory MongoDB ([`mongodb-memory-server`](https://github.com/typegoose/mongodb-memory-server)) and — finding it
empty — loads the Bhopal demo dataset automatically. The first run downloads a ~600 MB MongoDB binary and takes a
couple of minutes; every run after that starts in seconds.

Because that database lives in memory, **data resets on every restart.** For persistence, point `MONGODB_URI` at a
real MongoDB (Atlas free tier works) and run `npm run seed` once.

### Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Super admin | `admin@shopzy.in` | `Admin@1234` |
| Shop owner | `owner1@shopzy.in` | `Password@123` |
| Customer | `aditya.sharma@example.com` | `Password@123` |

### Useful commands

```bash
npm run dev            # API + web together
npm run dev:server     # API only
npm run dev:web        # web only
npm run seed           # reload the demo dataset (needs a persistent MONGODB_URI)
npm test               # automated API + unit tests
npm run test:e2e       # browser journeys (install Chromium first; see LAUNCH.md)
npm run lint           # ESLint across both workspaces (0 errors)
npm run typecheck      # strict TypeScript across both workspaces (0 errors)
npm run audit          # all dependencies: fail on every severity, no exceptions
npm run audit:production # runtime dependencies: fail on every severity
npm run build          # production builds
```

### With Docker

Set distinct random `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values (at least
32 characters each) and a strong `SEED_ADMIN_PASSWORD` in the Compose environment
first. See [SECURITY.md](./SECURITY.md) for the proxy and migration requirements.

```bash
docker compose up --build       # web + proxied API :8080, Mongo replica set, Redis
docker compose run --rm seed    # load the demo data
```

---

## What's implemented

**Discovery**
- Geospatial search with radius filter, powered by a `2dsphere` index and `$geoNear`
- Composite relevance scoring: name match, tags, rating, popularity, verified/featured boosts, distance decay
- Filters: category, rating, price ceiling, open-now, has-offers, delivery, booking, parking, UPI, verified-only
- Sorting: relevance, distance, rating, price (both ways), popularity, recency
- Faceted counts for categories, ratings and price bands, computed in the same round trip
- Autocomplete across shop names, tags and price-list item names
- Trending searches derived from the analytics event stream

**Price comparison** — matches reviewed catalog identities across nearby shops,
ranks one available offer per shop cheapest first, and calculates min/avg/max
before limiting the displayed rows. Owners confirm prices; customers can report discrepancies.

**Accounts & auth**
- Register / login by email *or* phone, bcrypt (cost 12), JWT access + refresh tokens
- Refresh-token **atomic rotation with replay detection**; logout revokes access and refresh tokens
- 6-digit OTP phone verification (HMAC-stored, 5-minute TTL, 3-attempt cap)
- Password reset, password change, RBAC across four roles
- DPDP Act compliance: data export and account erasure

**Shops**
- Full CRUD scoped to the owner, admin override, soft delete
- Nested price lists with variants, compare-at prices and availability
- Offers with percentage / fixed / BOGO discount types and validity windows
- Timezone-aware, break-aware, holiday-aware opening hours
- Image upload with MIME + extension validation and server-generated filenames
- Per-shop analytics: views, call clicks, direction requests, conversion rate, 30-day trend

**Reviews** — one per user per shop (enforced by a unique index), owner replies, helpful votes, photo support,
rating aggregates denormalised onto the shop with full recalculation on every change.

**Admin panel** — verification queue with approve/reject and mandatory rejection reasons, featured-shop toggles,
user suspension, review moderation, platform analytics including zero-result search queries.

**Frontend** — 11 routes, responsive from 360 px up, route-level code splitting, skeleton loaders, optimistic
toasts, keyboard-navigable autocomplete, accessible focus management, and Schema.org `LocalBusiness` +
`AggregateRating` JSON-LD on every shop page.

---

## Architecture

### Deployed topology

```
                        ┌──────────────┐
                        │   Browser    │
                        └──────┬───────┘
                               │ HTTPS
                        ┌──────▼───────┐
                        │  CDN + WAF   │   Cloudflare / CloudFront
                        └──────┬───────┘
                               │
                 ┌─────────────┴─────────────┐
                 │                           │
          ┌──────▼───────┐          ┌────────▼────────┐
          │ nginx (SPA)  │          │  API Gateway    │  TLS, rate limit
          │ static bundle│          │  / Load balancer│
          └──────────────┘          └────────┬────────┘
                                             │
                              ┌──────────────▼──────────────┐
                              │   Node.js API (N replicas)  │
                              │   Express + TypeScript      │
                              │                             │
                              │  routes → validators →      │
                              │  controllers → services →   │
                              │  models                     │
                              └──────┬───────────────┬──────┘
                                     │               │
                      ┌──────────────▼───┐     ┌─────▼──────┐
                      │ MongoDB          │     │  Redis     │
                      │ replica set      │     │  cache +   │
                      │ 2dsphere + text  │     │  limiter   │
                      └──────────────────┘     └────────────┘
```

### Request pipeline

Every request passes through the same ordered chain:

```
helmet → cors → body parsers → hpp → mongoSanitize → requestContext
      → rateLimit → route → validate(zod) → auth → rbac
      → controller → service → model → MongoDB
      → serializer → response envelope
                                    ↘ errorHandler (normalises everything)
```

**Layer responsibilities**

| Layer | Owns | Never does |
| --- | --- | --- |
| Routes | URL shape, middleware order | Business logic |
| Validators | Zod schemas; coerce and whitelist input | Database access |
| Controllers | HTTP concerns, status codes | Query building |
| Services | Business rules, transactions, cache invalidation | Touch `req`/`res` |
| Serializers | Shaping responses per audience (public / owner / admin) | Fetch data |
| Models | Schema, indexes, hooks | Cross-entity orchestration |

The rule that keeps this honest: **services never import Express types.** They are callable from an HTTP handler, a
cron job, or a queue worker without modification.

### Response envelope

Every endpoint returns the same shape, so the client has exactly one parsing path:

```jsonc
// success
{ "success": true, "data": [...], "meta": { "page": 1, "total": 42, "facets": {...} } }

// failure
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }
```

---

## Tech stack

| Layer | Choice | Why |
| --- | --- | --- |
| Frontend | React 18 + Vite 6 + TypeScript 5.7 | Fast HMR, strict typing, tiny production bundles |
| Server state | TanStack Query | Caching, background refetch, `keepPreviousData` for flicker-free paging |
| Client state | Zustand | Auth/location/toasts without Redux boilerplate |
| Styling | Tailwind CSS v4 | Utility-first with a design-token theme; no runtime CSS-in-JS cost |
| Backend | Node.js + Express + TypeScript 5.7 | Async I/O suits an I/O-bound search API |
| Validation | Zod | One schema validates *and* infers the TypeScript type |
| Database | MongoDB + Mongoose | Geospatial queries and flexible per-category price lists |
| Cache | Redis (in-process fallback) | Shared cache and rate-limit counters across replicas |
| Auth | JWT access + rotating refresh | MongoDB sessions provide immediate revocation; atomic token rotation |
| Logging | Winston | JSON in production for ELK/CloudWatch, readable in dev |
| Testing | Vitest + Supertest + mongodb-memory-server + Playwright | Real HTTP/database and browser journeys; delivery providers are mocked |

### Why MongoDB rather than PostgreSQL

Three properties of this domain drove the decision:

1. **Price lists are heterogeneous.** A salon lists services with durations; a kirana lists SKUs by weight; a gym
   lists membership tiers. In SQL that's an EAV table or a JSONB column — both give up the ergonomics.
2. **Geospatial queries are first-class.** `$geoNear` filters *while walking* the `2dsphere` index and returns
   distance in the same pass, so filtering, distance calculation, scoring and faceting happen in a single
   aggregation.
3. **Reads dominate writes ~50:1.** Denormalising rating aggregates and price ranges onto the shop document turns
   the hot path into a single-collection query — no joins on the read path at all.

The trade-off is real: no foreign keys, no cross-document transactions by default. We compensate with a unique
compound index on `(shopId, userId)` for reviews, and by recomputing aggregates from source rather than
incrementing counters (see `recalculateRatings`).

---

## Project layout

```
shopzy/
├── server/
│   ├── src/
│   │   ├── config/         env (Zod-validated), db, logger
│   │   ├── models/         User, Shop, Review, Category, AnalyticsEvent
│   │   ├── middleware/     auth, rbac, validate, sanitize, rateLimit, upload, error
│   │   ├── validators/     Zod schemas per resource
│   │   ├── services/       auth, shop, search, review, serializers
│   │   ├── controllers/    HTTP handlers
│   │   ├── routes/         versioned route tables
│   │   ├── utils/          cache, token, otp, geo, hours, slug, ApiError
│   │   ├── seed/           Bhopal dataset + loader
│   │   ├── app.ts          Express assembly
│   │   └── index.ts        bootstrap + graceful shutdown
│   ├── tests/              API, unit, price-trust and provider tests
│   └── Dockerfile
├── web/
│   ├── src/
│   │   ├── components/     Layout, SearchBar, ShopCard, CategoryIcon, ui primitives
│   │   ├── pages/          Home, Search, ShopDetail, Compare, Auth, Owner, Admin, Misc
│   │   ├── lib/            api client, queries, hooks, formatters
│   │   ├── store.ts        auth / location / toast stores
│   │   └── App.tsx         router + guards
│   ├── nginx.conf
│   └── Dockerfile
├── scripts/                audit gate, tooling scripts
├── docker-compose.yml
└── .github/workflows/ci.yml
```

---

## Configuration

Copy `server/.env.example` to `server/.env`. Every variable is validated by Zod at boot — the process exits with a
readable error rather than failing at the first request.

| Variable | Default | Notes |
| --- | --- | --- |
| `MONGODB_URI` | *(empty)* | Empty → in-memory MongoDB in dev; **required** in production |
| `REDIS_URL` | *(empty)* | Empty → in-process LRU cache; **required** in production unless `SINGLE_INSTANCE=true` |
| `SINGLE_INSTANCE` | `false` | Explicitly accept a single replica without Redis (rate limits and idempotency locks become per-process) |
| `METRICS_TOKEN` | *(empty)* | When set, `/metrics` requires `Authorization: Bearer <token>` |
| `ERROR_WEBHOOK_URL` | *(empty)* | Receives a JSON payload for every 5xx (Sentry relay, collector or alert bridge) |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | dev placeholders | Boot **fails** in production if left at defaults or shorter than 32 characters |
| `JWT_ACCESS_TTL` / `JWT_REFRESH_TTL` | `15m` / `7d` | |
| `BCRYPT_ROUNDS` | `12` | |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Comma-separated CORS allow-list |
| `RATE_LIMIT_GENERAL` / `_AUTH` / `_SEARCH` | `100` / `5` / `10` | Requests per minute |
| `MAX_UPLOAD_MB` | `5` | |

---

## API reference

Base path `/api/v1`. 🔒 = auth required, 👑 = admin only.

The machine-readable contract is served at `GET /api/v1/openapi.json` (OpenAPI 3.1) and rendered at
`GET /api/v1/docs`. Create endpoints accept an optional `Idempotency-Key` header: a repeated key replays the original
2xx response for 24 h, while the same key with a different body is rejected with `422 IDEMPOTENCY_KEY_REUSED`.
Search responses include `meta.totalIsExact` — `false` means `openNow` hit the candidate cap, so `meta.total` is a
lower bound and the UI should render "N+".

### Auth
```
POST   /auth/register            Create account (customer or owner)
POST   /auth/login               Sign in by email or phone
POST   /auth/refresh             Rotate tokens
POST   /auth/logout              Revoke the session (access and refresh tokens)
POST   /auth/otp/request         Send a phone OTP
POST   /auth/verify-phone        Confirm the OTP
POST   /auth/forgot-password     Begin reset
POST   /auth/reset-password      Complete reset
POST   /auth/change-password  🔒 Change while signed in
GET    /auth/me               🔒 Current profile
PUT    /auth/me               🔒 Update profile
PUT    /auth/me/location      🔒 Save location
```

### Discovery
```
GET    /shops                    Search (see parameters below)
GET    /shops/suggest            Autocomplete
GET    /shops/trending           Trending searches
GET    /shops/compare            Price comparison
GET    /shops/nearby             Nearest shops
GET    /shops/:slug              Shop detail
GET    /shops/:slug/similar      Similar shops nearby
GET    /categories               All categories
GET    /categories/:slug/shops   Shops in a category
```

**Search parameters**

| Parameter | Type | Notes |
| --- | --- | --- |
| `q` | string | Matches name, description, tags, category, item names |
| `lat`, `lng` | float | Must be supplied together |
| `radius` | 0.5–50 | Kilometres, default 5 |
| `category`, `subCategory`, `city` | string | |
| `minRating` | 0–5 | |
| `minPrice`, `maxPrice` | number | Overlap match against the shop's price range |
| `openNow`, `hasDelivery`, `hasBooking`, `hasParking`, `acceptsUPI`, `verifiedOnly` | boolean | |
| `sort` | enum | `relevance`, `distance`, `rating`, `price_low`, `price_high`, `popularity`, `newest` |
| `page`, `limit` | int | `limit` capped at 50 |

```bash
curl "http://localhost:4000/api/v1/shops?q=haircut&lat=23.2599&lng=77.4126&radius=10&sort=distance"
curl "http://localhost:4000/api/v1/shops/compare?item=Haircut&lat=23.2599&lng=77.4126&radius=20"
```

### Shops, reviews, account, admin
```
POST   /shops                 🔒 Create (owner)
PUT    /shops/:id             🔒 Update (owner or admin)
DELETE /shops/:id             🔒 Soft delete
GET    /shops/mine            🔒 My shops
GET    /shops/:id/analytics   🔒 Owner analytics
POST   /shops/:id/images      🔒 Upload images
POST   /shops/:id/track          Record an interaction

GET    /shops/:id/reviews        List reviews
POST   /shops/:id/reviews     🔒 Write a review
PUT    /reviews/:id           🔒 Edit own review
DELETE /reviews/:id           🔒 Delete own review
POST   /reviews/:id/helpful   🔒 Toggle helpful
POST   /reviews/:id/reply     🔒 Owner reply

GET    /me/saved-shops        🔒 Saved shops
POST   /me/saved-shops/:id    🔒 Toggle saved
GET    /me/export             🔒 Export my data (DPDP)
DELETE /me/account            🔒 Erase my account (DPDP)

GET    /admin/dashboard       👑 Platform stats
GET    /admin/shops           👑 Verification queue
PUT    /admin/shops/:id/verify 👑 Approve / reject
PUT    /admin/users/:id/status 👑 Suspend / reactivate
GET    /admin/analytics       👑 Search & city analytics
```

---

## Data model

```
┌──────────────────┐        owns          ┌──────────────────┐
│      User        │ 1 ─────────────── ∞  │      Shop        │
├──────────────────┤                      ├──────────────────┤
│ _id              │                      │ _id              │
│ email      (uniq)│                      │ ownerId     (FK) │
│ phone      (uniq)│                      │ slug       (uniq)│
│ passwordHash     │                      │ basicInfo{}      │
│ role             │                      │ contact{}        │
│ profile{}        │                      │ location  (GeoJSON)
│ location (2dsph) │                      │ media{}          │
│ preferences{}    │                      │ businessHours{}  │
│ savedShops[]  ───┼──── saves ─────────► │ pricing.items[]  │
│ searchHistory[]  │                      │ offers[]         │
└────────┬─────────┘                      │ features{}       │
         │                                │ ratings{}   ◄────┼── derived
         │ writes                         │ analytics{}      │
         │                                │ verification{}   │
         │                                │ priceRange{}◄────┼── derived
         │                                └────────┬─────────┘
         │                                         │
         │        ┌──────────────────┐             │
         └──────► │     Review       │ ◄───────────┘
                  ├──────────────────┤
                  │ shopId      (FK) │
                  │ userId      (FK) │   UNIQUE (shopId, userId)
                  │ rating   (1–5)   │
                  │ comment          │
                  │ helpful{}        │
                  │ reply{}          │
                  └──────────────────┘

┌──────────────────┐                      ┌──────────────────┐
│    Category      │ ◄── categorises ──── │ AnalyticsEvent   │
├──────────────────┤                      ├──────────────────┤
│ slug       (uniq)│                      │ eventType        │
│ subCategories[]  │                      │ shopId / userId  │
│ stats{}          │                      │ query, filters   │
└──────────────────┘                      │ createdAt (TTL)  │
                                          └──────────────────┘
```

### Indexes

| Collection | Index | Serves |
| --- | --- | --- |
| `shops` | `location` **2dsphere** | `$geoNear`, radius filtering |
| `shops` | text on name/description/tags/item names (weighted) | Keyword relevance |
| `shops` | `{city, category, verification.status, isActive}` | The default browse query |
| `shops` | `{ratings.average, ratings.total}` | Rating sort |
| `shops` | `{isFeatured, ratings.average}` | Homepage rail |
| `reviews` | `{shopId, userId}` **unique** | One review per user per shop |
| `reviews` | `{shopId, createdAt}` | Paginated review list |
| `users` | `email`, `phone` unique; `location` 2dsphere sparse | Login, nearby users |
| `analyticsEvents` | `{createdAt}` **TTL 180d** | Automatic retention |

**Two fields are deliberately denormalised.** `ratings.{average,total,breakdown}` and `priceRange.{min,max}` are
copies of data derivable from elsewhere. Keeping them on the shop document means sorting by rating or filtering by
price is a single indexed field lookup instead of a `$lookup` or `$unwind` on every search. Both are recomputed
from source whenever the underlying data changes, so they cannot drift.

---

## Search engine

One aggregation pipeline does the whole job:

```js
[
  { $geoNear: {                        // must be first; filters via the 2dsphere index
      near: { type: 'Point', coordinates: [lng, lat] },
      distanceField: 'distanceMeters',
      maxDistance: radius * 1000,
      query: { isActive: true, ...filters },   // applied during the index walk
      spherical: true } },
  { $addFields: { distanceKm: { $divide: ['$distanceMeters', 1000] } } },
  { $addFields: { /* relevance signals */ } },
  { $addFields: { score: /* composite */ } },
  { $facet: {                          // page + facet counts in one round trip
      items:      [ { $sort }, { $skip }, { $limit }, { $project } ],
      total:      [ { $count: 'value' } ],
      categories: [ { $group }, { $sort }, { $limit: 12 } ],
      ratings:    [ { $bucket: { boundaries: [0,1,2,3,4,5.01] } } ],
      prices:     [ { $bucket: { boundaries: [0,100,500,1000,5000,MAX] } } ] } }
]
```

### Relevance formula

```
score = (1
         + 3.0 · nameMatch
         + 1.5 · tagMatch
         + 0.4 · rating
         + 0.15 · ln(1 + views))
      × (isFeatured ? 1.3 : 1)
      × (isVerified ? 1.2 : 1)
      × 1 / (1 + distanceKm / 5)
```

The distance decay is deliberately gentle: a shop 5 km away scores half a shop next door, but a strong name match
still beats a weak nearby result. That matches how people actually search — *"I want a good barber"* more often
than *"I want the closest barber."*

### Two constraints worth knowing

**MongoDB forbids `$text` inside `$geoNear`.** Both must be the first pipeline stage, so they cannot be combined.
Geo-aware keyword search therefore uses a multi-field regex (escaped against ReDoS) rather than the text index. The
text index still exists and serves non-geo queries. At scale this whole stage moves to Elasticsearch, which handles
geo *and* full-text scoring in one query — that's the migration described in [Scaling path](#scaling-path).

**`openNow` cannot be a query predicate.** Whether a shop is open depends on its own IANA timezone, its break
windows and any holiday overrides — none of which MongoDB can evaluate. It is applied in `getOpenState()` after
candidates return. The trade-off is that `openNow` filters the current page rather than the total, so the result
count is an upper bound when it's active.

### Caching

| Key pattern | TTL | Invalidated by |
| --- | --- | --- |
| `shop:{slug}` | 1 h | Any write to that shop |
| `shops:search:{hash}` | 5 min | Any shop write (prefix flush) |
| `shops:nearby:{lat}:{lng}:{r}:{hash}` | 2 min | Any shop write |
| `categories:all` | 1 h | Category or shop write |

Authentication state is held separately in MongoDB's `authstates` collection,
with expiry checks and a TTL index. Evicting cache entries cannot restore revoked sessions.

Coordinates are rounded to three decimals (~110 m) before hashing, so users standing near each other share cache
entries instead of each minting their own.

---

## Security

Mapped against the OWASP Top 10:

| Risk | Mitigation | Where |
| --- | --- | --- |
| **A01 Broken access control** | RBAC middleware; every mutation re-checks ownership server-side via `assertCanManage`; admins cannot modify other admins | `middleware/auth.ts`, `services/shop.service.ts` |
| **A02 Cryptographic failures** | bcrypt cost 12; `passwordHash` has `select: false`; OTPs stored as HMAC only; `httpOnly` + `secure` + `sameSite` cookies | `models/User.ts`, `utils/otp.ts` |
| **A03 Injection** | Zod parses and **replaces** every request segment; `mongoSanitize` strips `$`-prefixed and prototype keys; regex input escaped and length-capped | `middleware/validate.ts`, `middleware/sanitize.ts` |
| **A04 Insecure design** | Refresh-token rotation with replay detection; OTP attempt caps; owners cannot review their own shops | `services/auth.service.ts` |
| **A05 Misconfiguration** | Helmet CSP + HSTS; `x-powered-by` off; stack traces never serialised in production; boot fails on default secrets | `app.ts`, `config/env.ts` |
| **A06 Vulnerable components** | Fail-closed audit gates at every severity across development and production packages | `.github/workflows/ci.yml` |
| **A07 Auth failures** | Generic credential errors; per-IP auth limits; atomic OTP attempts; suspended accounts rejected on every request | `services/auth.service.ts` |
| **A08 Integrity failures** | Decode and re-encode uploads as WebP; strip metadata; byte/pixel caps; generated filenames; `nosniff` | `services/media-storage.service.ts` |
| **A09 Logging failures** | Correlation ID per request; structured JSON logs; auth events and admin actions logged with actor | `middleware/requestContext.ts` |
| **A10 SSRF** | No user-supplied URL is ever fetched server-side | — |

### Dependency advisories

`npm run audit` fails on findings at every severity across all dependencies.
`npm run audit:production` fails on every severity in the production dependency tree.
Both reject registry errors and incomplete reports; there are no advisory exceptions.
See [SECURITY.md](./SECURITY.md) for the audit findings, remaining development-tool
advisories and deployment changes. A passing gate is not a guarantee of a vulnerability-free system.

Three decisions worth calling out:

**Login responses are indistinguishable.** Wrong password and non-existent account return byte-identical bodies.
Without this, an attacker enumerates valid accounts before attempting credential stuffing. Verified by test.

**Refresh tokens are single-use.** MongoDB atomically replaces the session's current
`jti`. Parallel requests cannot both rotate the same token. Logout deletes the
session, and access tokens require an active session on every authenticated request.

**Profile updates map fields explicitly.** `updateMe` builds its `$set` field by field rather than spreading
`req.body`. A request containing `{"role": "super_admin"}` updates the name and silently discards the rest.
Verified by test.

---

## Performance

| Concern | Approach |
| --- | --- |
| Search latency | Single-pass `$geoNear` + `$facet`; filters pushed into the index walk |
| N+1 queries | Ratings and price ranges denormalised; zero joins on the read path |
| Payload size | Audience-specific serializers — search results omit hours, documents and raw analytics |
| Cold cache | Read-through helper; hot paths keyed by rounded coordinates |
| Bundle size | Route-level code splitting; vendor chunks; explicit icon registry instead of a namespace import |
| Analytics writes | Fire-and-forget, wrapped in try/catch — never in the response path |
| Connection churn | Mongoose pool (5–50); `keepAliveTimeout` tuned above the typical ALB idle timeout |

**Measured on the seeded dataset:** geo search with filters and facets returns in ~37 ms cold, ~1 ms cached.

**Frontend bundle** (gzipped): 25 kB app + 52 kB React + 15 kB Query + 9 kB CSS ≈ **101 kB initial load**. Route
chunks are 2.5–7 kB each.

An earlier version shipped an 855 kB main chunk because `import * as Icons from 'lucide-react'` defeats
tree-shaking — the namespace import pulls in every icon. Replacing it with an explicit registry of the 27 icons
actually used cut the chunk to 87 kB.

---

## Testing

```bash
npm test                          # audit + API integration + web unit tests
npm run test:coverage             # same, with the server coverage gate enforced
```

Server coverage is measured with `@vitest/coverage-v8` and gated in CI: a change that deletes tests or adds a large
untested module fails the build instead of silently eroding coverage.

Every API test runs real HTTP through Supertest against a real MongoDB instance
(`mongodb-memory-server`) — no mocked models, so index behaviour, validation hooks and aggregation pipelines are
genuinely exercised.

| File | Covers |
| --- | --- |
| `auth.test.ts` | Registration, login, token rotation & replay, OTP, privilege-escalation attempts, enumeration resistance |
| `shops.test.ts` | Geo filtering, distance sort, item-name matching, facets, ownership enforcement, soft delete |
| `reviews-admin.test.ts` | Rating recalculation, one-review-per-user, owner replies, verification workflow, DPDP rights |
| `platform.test.ts` | `/metrics` and token protection, trace propagation, OpenAPI/docs, idempotent creates, background-job drain, analytics flush, text search |
| `utils.test.ts` | Opening-hours logic (midnight crossing, breaks, holidays, timezones), Haversine, slugs |
| `web/tests/format.test.ts` | Currency/distance/time formatting, open-state labels, URL allow-listing and deep links |

Browser journeys run under Playwright (`npm run test:e2e`); CI additionally builds the API image, scans it with
Trivy, publishes a CycloneDX SBOM and boots the container against a real MongoDB for a smoke test.

---

## Deployment

### Containers

Both images are multi-stage. The API image builds TypeScript in one stage, installs production-only dependencies in
another, and copies just `dist/` and `node_modules` into a `node:22-alpine` runtime that runs as the non-root
`node` user under `dumb-init` (so `SIGTERM` reaches Node and graceful shutdown actually happens). The web image
builds the bundle and serves it from nginx with immutable caching on content-hashed assets and an SPA fallback.

```bash
docker compose up --build
docker compose run --rm seed
```

The API never calls `syncIndexes()` at boot. Index changes ship as a one-shot deploy job that runs **before** the new
pods roll out:

```bash
npm run db:indexes         # local/staging (tsx)
npm run db:indexes:prod    # production image (compiled dist/scripts/ensure-indexes.js)
```

### Production deploy and operations

- `deploy/docker-compose.prod.yml` + `deploy/.env.production.example` — registry images, `migrate` job wired ahead of
  `api`, Mongo/Redis not published to the host, noeviction Redis, log rotation
- `deploy/backup.sh` / `deploy/restore.sh` — gzipped `mongodump`, retention pruning, optional S3 upload, and a
  `--verify` restore mode that renames namespaces so a test restore can never touch live collections
- [`docs/OPERATIONS.md`](./docs/OPERATIONS.md) — deploy sequence, required config, backup/recovery targets
  (RPO 6 h / RTO 1 h), alert thresholds, incident checklist

Observability is built in: `GET /metrics` serves Prometheus text (request counters/histograms, job queue and cache
gauges, process memory; protect it with `METRICS_TOKEN` and keep it off the public load balancer), every response
carries a W3C `traceparent` (an upstream value is reused), and every 5xx is POSTed to `ERROR_WEBHOOK_URL`.

### Kubernetes notes

- `GET /livez` → liveness (no dependencies); `GET /api/v1/health` → liveness detail; `GET /api/v1/ready` → readiness
  (returns 503 until Mongo connects)
- `SIGTERM` drains in-flight requests, then the notification queue and buffered analytics, then closes Mongo and Redis,
  with a 15 s force-exit backstop
- The API is stateless — scale horizontally; set `REDIS_URL` so cache and rate-limit/idempotency state are shared
- Uploads must move to S3/Cloudinary before scaling past one replica (the local disk driver is dev-only)
- Run `node dist/scripts/ensure-indexes.js` as a pre-deploy Job when moving to Kubernetes

### Production checklist

- [ ] `MONGODB_URI` points at a replica set; `REDIS_URL` set (or `SINGLE_INSTANCE=true` deliberately)
- [ ] Index job (`db:indexes:prod`) run as part of every deploy
- [ ] `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` rotated to 32+ random bytes
- [ ] `CLIENT_ORIGIN` restricted to real origins
- [ ] `STORAGE_DRIVER=cloudinary` (or S3) configured
- [ ] TLS terminated upstream; HSTS confirmed
- [ ] Backups scheduled and a `bash deploy/restore.sh --verify` drill completed
- [ ] `/metrics` scraped and alerted; `ERROR_WEBHOOK_URL` pointed at the error tracker

---

## Scaling path

The current design is honest about where it breaks and what replaces it:

| Bottleneck | Appears at | Fix |
| --- | --- | --- |
| Regex keyword search | ~100 k shops/city | Elasticsearch — combines geo *and* full-text scoring, adds fuzzy matching and typo tolerance |
| `openNow` post-filtering | Any large result set | Precompute open/closed into a materialised field on a 15-minute cron |
| Analytics in MongoDB | ~10 M events | Stream to ClickHouse; keep only aggregates in Mongo |
| Local disk uploads | Second replica | Cloudinary/S3 with presigned direct uploads |
| Single API service | ~10 k concurrent users | Split auth / shop / search into separate services behind the gateway |
| Synchronous side effects | High write volume | Move image processing and notifications to a Bull/RabbitMQ queue |

The layering is what makes each of these a contained change. Swapping the search backend means rewriting
`services/search.service.ts` — routes, validators, controllers and every client stay untouched, because they only
ever depended on the `SearchResult` shape.

---

## Project report material

Everything a college submission needs is in [`docs/`](./docs):

| Document | Contents |
| --- | --- |
| [`docs/diagrams.md`](./docs/diagrams.md) | System architecture (3-tier), ER diagram, DFD levels 0 & 1, use-case diagram, deployment diagram, sequence diagrams |
| [`docs/viva.md`](./docs/viva.md) | Likely examiner questions with worked answers, and the design trade-offs behind each decision |

**Talking points that hold up under questioning:**

1. **Why `2dsphere` and not `lat`/`lng` columns?** A B-tree on two floats can't answer "within 5 km" without
   scanning a bounding box and post-filtering. `2dsphere` builds an S2 geometry index; `$geoNear` walks it in
   distance order and stops at `maxDistance` — the sort comes free.
2. **Why JWTs with sessions?** JWT signatures authenticate the token, while a shared MongoDB
   session lookup provides immediate logout and atomic refresh rotation. Both checks are required.
3. **Why denormalise ratings?** A `$lookup` on reviews for every search result is O(results) extra work per query.
   One number on the shop document makes it O(1) and indexable — at the price of recalculation on every review
   change, which is the rarer operation by two orders of magnitude.
4. **Where does this break?** Named explicitly in [Scaling path](#scaling-path) above — knowing the limits is the
   point of the exercise.

---

## Licence

MIT — built as a major project, structured to survive contact with real users.
