# Price comparison and launch setup

## 1. Shared catalog

`GET /api/v1/catalog?q=atta&category=grocery` returns the reviewed entries in
`server/src/catalog.ts`. Each stable id fixes brand, quantity, unit and variant.
Services specify what is included. Prices remain owner supplied; linking an item
does not certify service quality or live stock.

In **Owner dashboard → Edit listing & prices**, add an item and choose **Compare as**.
The catalog supplies its name and unit. Custom entries remain visible on the shop
page but are excluded from comparison rankings. One catalog entry per shop is
allowed. All current comparison prices are INR; foreign currencies are excluded.

The comparison page asks users to select a particular entry when a search has
multiple matches. It compares only the selected id, in the chosen radius, among
active verified shops with available items. Without a location, the page labels
the search as covering all listed locations.

To expand the catalog, add an explicitly reviewed entry with a new id and a full
specification. Never reuse an existing id for another size, brand or variant.
This initial catalog is maintained in source control, not through an admin editor.

Existing databases require no destructive migration. Existing prices stay custom
until an owner links them. Demo seeding links only explicit reviewed aliases and
does not manufacture confirmation dates. Do not run the destructive demo seed
against a live database to upgrade it.

## 2. Confirmation and reports

New or changed prices receive a server timestamp. Sending back an unchanged item
with its `id` preserves its timestamp and identity. Unrelated shop edits do not
refresh prices. Client-supplied timestamps are ignored.

Owners can select **Confirm all saved prices** after saving edits. Customers see
when the owner last confirmed each price; prices older than 30 days carry a
reminder to check with the shop. Older items without a date show “not yet confirmed”.

Signed-in customers can report a listed price, optionally recording the observed
amount. Reports preserve the listed amount at submission time. An open report
from the same customer for the same item is deduplicated. Only the shop owner and
admins can read or resolve reports; reporter identities are not shown in the UI.
Owners review reports under **Price accuracy**. Confirming prices does not silently
resolve reports. Account export includes the user's reports; account deletion
removes them.

Endpoints:

- `POST /shops/:id/prices/confirm`
- `POST /shops/:id/price-reports` — `{ itemId, reason, observedPrice? }`
- `GET /shops/:id/price-reports` — up to 100 open reports, newest first
- `PUT /shops/:id/price-reports/:reportId/resolve`

These paths use the `/api/v1` prefix and existing authentication/CSRF protection.

## 3. Statistics and errors

`GET /shops/compare?item=atta&catalogId=aashirvaad-atta-5kg&limit=20` returns
rows and metadata containing `catalogOptions`, `selectedCatalog` and `stats`.
`count` is the number of distinct matching shops; `displayedCount` is the number
of returned rows. Min/average/max cover **all matching shops before the display
limit**, with at most one offer per shop. The scope is `all_matching_shops`.

API failures have a retry state. Empty results and ambiguous searches have
separate states. Radius selection is respected, including values under 10 km.

## 4. Homepage counts

The homepage reads category names and counts from `/categories`. Counts include
active verified shops and are cached with the existing category cache. The
unmeasured daily-customer claim has been removed. Illustration assets remain
static; usage statistics are not fabricated.

## 5. Configure live delivery and persistent images

The integrations are implemented and tested with mocked provider responses.
Actual delivery and storage require your own accounts. No provider credentials
are included, and tests do not send real messages or upload real images.

Set these through the hosting platform's secret settings or a local
`server/.env` (never commit secrets):

```dotenv
APP_URL=https://your-shopzy-domain.example
CLIENT_ORIGIN=https://your-shopzy-domain.example
SMS_PROVIDER=twilio
TWILIO_ACCOUNT_SID=your-account-sid
TWILIO_AUTH_TOKEN=your-auth-token
TWILIO_FROM=your-sms-enabled-number
EMAIL_PROVIDER=resend
RESEND_API_KEY=your-api-key
EMAIL_FROM=SHOPZY <noreply@your-verified-domain.example>
STORAGE_DRIVER=cloudinary
CLOUDINARY_CLOUD_NAME=your-cloud-name
CLOUDINARY_API_KEY=your-api-key
CLOUDINARY_API_SECRET=your-api-secret
```

Also configure persistent MongoDB, shared Redis, unique JWT secrets and HTTPS
using the existing deployment instructions. MongoDB holds sessions, OTP attempts
and single-use reset tokens; Redis shares rate limits and listing caches across
API replicas. Configure Redis with `maxmemory-policy noeviction`. `APP_URL` is the public web
origin used for password-reset links; it is independent of the API URL. Production
reset links require HTTPS when a live messaging provider is enabled.

Twilio receives Indian mobile numbers as `+91...`. Use an SMS-enabled sender and
complete the provider's India delivery/sender registration requirements before
testing with users. Resend requires a verified sender domain. Phone-based password
resets send an SMS link; email-based resets send an email link.

Selected providers with missing settings fail configuration validation.
`development` delivery returns codes/tokens only in the applicable development
flows and never sends a message. It does **not** provide production delivery:
production OTP requests fail if SMS is unconfigured. Password-reset responses
remain generic to avoid account disclosure; delivery failures are logged without
tokens, message contents or provider response bodies. Provider acceptance is not
a guarantee of final SMS/email delivery; monitor the provider dashboards.
If signup succeeds but SMS delivery fails, the account remains usable and the UI
prompts the customer to retry phone verification from their account.

Cloudinary mode decodes images in memory, bounds their pixel count and re-encodes
them as WebP without metadata before uploading to app-generated `shopzy/` ids.
Images survive API restarts and work across
replicas. Failed multi-image submissions attempt cleanup. Deletion is restricted
to generated ids in the configured account; failed cleanup is logged for operator
review. Existing local images are not automatically copied: keep serving the old
upload volume or migrate those files separately before retiring it.

Local development and Docker's named upload volume remain supported through
`STORAGE_DRIVER=local`. Configure Compose provider values in the root environment
or shell; Compose passes them into the API container. Setting Cloudinary avoids
depending on that volume for new uploads.

Before public use, verify one OTP, one email and one phone password reset, and an
image upload/delete with your own test accounts. Check that image URLs still work
after an API restart. These live checks have not been performed by the automated
tests.

## 6. Automated verification

Use Node.js 22.13+ on the 22 LTS line, or Node.js 24 LTS. API and frontend unit
tests run on Vitest; browser journeys run on Playwright.

```sh
npm run typecheck
npm run lint
npm test
npm run test:coverage -w server
npm run build
npm run audit
npx playwright install chromium
npm run test:e2e
```

For an existing Chrome installation, set `PLAYWRIGHT_CHANNEL=chrome` when running
browser tests. `npm run test:e2e:ui` opens Playwright's interactive test runner.

Browser tests start an isolated in-memory MongoDB and dedicated API/web servers
on ports 4100/5180. They do not connect to `MONGODB_URI`, reuse an existing server,
seed your application database, or call live messaging providers. The suite covers
owner price entry and confirmation, admin verification, customer discovery and
comparison, price reporting and resolution, session restoration after reload,
denied geolocation, request failure/retry, and homepage counts. Failure diagnostics
go to `test-results/` and `playwright-report/`. CI installs Chromium and runs these
tests alongside the API suite.

## 7. Full-stack deployment on Vercel (free tier)

Root [vercel.json](vercel.json) builds both workspaces (`npm run build`), serves
`web/dist` as the SPA, and routes `/api/*`, `/static/*`, `/livez`, `/readyz`,
and `/metrics` to [api/index.js](api/index.js) (`server/src/serverless.ts`) on
the same origin so `sameSite: 'strict'` refresh and CSRF cookies work without
cross-origin workarounds.

1. Import the repository into Vercel with **Root Directory** left at the repo root (`.`),
   leave `VITE_API_URL` unset so calls stay same-origin (`/api/v1`), and set:
   ```dotenv
   NODE_ENV=production
   MONGODB_URI=<your-mongodb-atlas-uri>
   SINGLE_INSTANCE=true
   JWT_ACCESS_SECRET=<random-32+-chars>
   JWT_REFRESH_SECRET=<different-random-32+-chars>
   METRICS_TOKEN=<random-32+-chars>
   MAX_UPLOAD_MB=4
   ```
   Optional persistent media/notifications: attach a public **Vercel Blob** store
   (`BLOB_READ_WRITE_TOKEN`, which automatically sets the default driver to
   `vercel_blob`) or configure Cloudinary (`STORAGE_DRIVER=cloudinary`), Resend
   (`EMAIL_PROVIDER=resend`), or Twilio (`SMS_PROVIDER=twilio`) per Section 5.
   (`STORAGE_DRIVER=local` falls back to ephemeral `/tmp` on Vercel.)
2. Run index creation and initial super-admin bootstrap once from a terminal with access
   to `MONGODB_URI`:
   ```sh
   npx tsx server/src/scripts/ensure-indexes.ts
   ADMIN_EMAIL=you@example.com ADMIN_PHONE=9876543210 ADMIN_PASSWORD='...' npm run create-admin -w server
   ```
   Or seed the Bhopal demo catalog once on a fresh database with `NODE_ENV=production`,
   `SEED_ALLOW_DEMO_DATA=true`, `SEED_ADMIN_EMAIL=...`, `SEED_ADMIN_PASSWORD=...`, and `--force`.
