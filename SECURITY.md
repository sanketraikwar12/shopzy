# Security review — 2026-11-02

This review covers the application source, dependency audit, automated API/browser
flows and deployment configuration. It is not a penetration test of a live deployment.

## Fixes

- MongoDB-backed sessions revoke access immediately at logout. Refresh rotation,
  reset-link consumption and OTP attempts use atomic database operations. Reset
  links and OTPs belong to a particular account/password epoch.
- Authentication limits use the connection IP instead of unvalidated body fields.
  OTP numbers are normalized before limiting. Sensitive routes reject requests
  when their limiter fails. Live counters cannot be displaced by listing caches.
- CSRF checks apply in tests as well as production for cookie-authenticated
  requests. Authenticated responses are marked `no-store`.
- New passwords exceeding bcrypt's 72-byte limit are rejected; long login input
  cannot authenticate via a truncated prefix. JSON errors return 400/413, and
  query tokens are excluded from request/error logs.
- Images are decoded, restricted to raster formats and 16 megapixels, resized to
  at most 2560 × 2560, and re-encoded as WebP without metadata before storage.
  HTML/SVG disguised as images are rejected without writing public files.
- Saved-shop and review endpoints enforce published-listing visibility. Moderator
  removals cannot be bypassed by recreating the review. Helpful/saved toggles are
  atomic. Account deletion requires the password and recalculates review ratings.
- Shop edits preserve omitted prices/tags/offers. Genuine name/location/category
  changes reopen verification; unchanged submissions retain verification.
- Frontend account changes clear private query caches. Account deletion now asks
  for the password; failed logout displays a retry error without pretending success.
- Docker no longer publishes MongoDB/Redis on external interfaces or exposes the
  API directly. It requires explicit JWT secrets and preserves native image/Redis
  dependencies. Nginx correctly proxies image URLs; Vercel has security headers.
- Dependency audit failures cannot produce false passes. CI checks every severity
  for both production dependencies and the complete development tree.

## Dependency results

The initial audit reported 36 affected packages (3 high, 29 moderate, 4 low).
Compatible dependency updates, Zod 4 schema adjustments and the `image-size`
2.0.4 override remove all high findings. The production audit reports **zero**
findings at every severity.

The follow-up migration removes the remaining 32 development findings. Jest and
ts-jest have been replaced by Vitest 5, retaining all previous tests and removing
the vulnerable deepmerge dependency. ESLint 10 and compatible plugins replace the
legacy minimatch consumers. The minimatch override now resolves to patched 11.0.4;
all remaining consumers use its modern API. Lint and tests verify compatibility.

The full dependency tree now reports **zero vulnerabilities at every severity**.
There are no audit exceptions or ignored advisories. The default audit threshold
is now `low`, including the full development tree in CI.

## Follow-up correctness fixes

- Updating one opening-hours field preserves other days, times, breaks, timezone
  and holiday overrides. Invalid timezones and detail-page coordinates are rejected.
- Both category endpoints count only active, verified shops. Concurrent/repeated
  shop deletion decrements category counters once.
- Login and password reset accept the same Indian phone formats as registration.
  OTP requests for nonexistent or inactive accounts do not call delivery providers.
- Suspending an account invalidates its credential epoch, so reactivation cannot
  restore old access/refresh tokens. Erased accounts cannot be reactivated.
- Browser requests retain explicit false/zero filters and work when sessionStorage
  is disabled. Incorrect credentials no longer trigger token refresh or sign-out.
- Shop edits and admin verification/moderation invalidate affected public caches,
  including category counts. Missing geolocation support uses the Bhopal fallback.

## Deploying this update

- Tooling now requires Node.js 22.13+ on the 22 LTS line, or Node.js 24 LTS.
  CI and Docker use Node 22. Run `npm ci` after pulling the dependency changes.
- Existing access/refresh tokens and outstanding cache-backed OTP/reset links are
  invalidated. Users must sign in again and request new verification/reset links.
  Accounts previously using passwords longer than 72 UTF-8 bytes must reset them.
  No destructive reseeding is required. Ensure the MongoDB `authstates` TTL index
  is created; expiry checks also run in the queries.
- Use persistent MongoDB and shared Redis for multiple API instances. Redis must
  use `maxmemory-policy noeviction`; sensitive routes return 503 during outages.
  The memory fallback is intended for local, single-process development.
- Set different random `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values of at
  least 32 characters in the Compose environment. Old documented defaults are
  rejected. `SEED_ADMIN_PASSWORD` is also required by the optional demo seed job.
  The demo dataset contains known owner/customer passwords; never seed it on a
  public service.
- Compose exposes the web/API through port 8080. MongoDB/Redis development ports
  bind only to loopback. Place HTTPS in front of the web server before public use.
  `TRUST_PROXY=true` assumes exactly one trusted proxy and blocked direct API
  access. Keep it false on direct deployments; review it for other topologies.
- New uploads are sanitized; existing files are not retroactively decoded.
  Review/migrate old public uploads before launch. Cloudinary, Twilio and Resend
  need real credentials and live verification described in [LAUNCH.md](LAUNCH.md).
- Docker was not available in the review environment, so image builds and running
  container behavior still require verification. No production system was changed.

## Verification

Verified locally: 192 backend tests, 5 frontend request tests, 5 audit-gate tests
and 7 browser tests passed (209 total). Lint, TypeScript, build and both audit
gates passed. TypeScript checks also cover the test source files. Backend V8
coverage generation passed and reported 83.65% line coverage.

Run `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`,
`npm run test:e2e`, `npm run audit` and `npm run audit:production`.
The API regression suite includes concurrency, upload spoofing, cache eviction,
CSRF, password bounds, unpublished listings, moderation and account deletion.
Browser coverage includes account switching, deletion and logout failure as well
as the owner → admin → customer price-comparison journey.
