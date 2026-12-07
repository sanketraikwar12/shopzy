# Operations runbook

Everything an on-call engineer needs for a SHOPZY deployment: the deploy
sequence, index migration, backups, restore, and the signals to alert on.

---

## 1. Deploy sequence

Ship changes in this order. The index job must finish before new API pods
receive traffic, otherwise a new query path can run against a missing index.

```
1. docker build -f server/Dockerfile -t registry/shopzy-api:<tag> .
2. docker build -f web/Dockerfile -t registry/shopzy-web:<tag> .
3. docker push registry/shopzy-api:<tag>  &&  docker push registry/shopzy-web:<tag>
4. Run the migration job (one shot, against the production database):
     docker run --rm --env-file deploy/.env.production \
       registry/shopzy-api:<tag> node dist/scripts/ensure-indexes.js
5. Roll out API pods (rolling, one at a time).
6. Roll out web pods.
7. Verify:  curl -fsS https://api.example.com/api/v1/health
            curl -fsS https://api.example.com/readyz
            curl -fsS -H "Authorization: Bearer $METRICS_TOKEN" https://api.example.com/metrics | head
```

`ensure-indexes` calls `syncIndexes()` on every model. It **drops indexes that
are no longer declared in the schema**, so review a schema diff before running
it on production. It is idempotent: running it twice changes nothing.

During a rolling deploy, keep at least one old pod alive until `/readyz` on the
new pod returns 200 and `/metrics` shows traffic — graceful shutdown waits for
in-flight requests, drains background notifications and flushes buffered
analytics (15s hard ceiling).

## 2. Required production configuration

| Variable | Why it is required |
| --- | --- |
| `MONGODB_URI` | Boot fails without it. |
| `REDIS_URL` | Shared rate limits and idempotency locks. Boot fails without it unless `SINGLE_INSTANCE=true`. |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | ≥ 32 chars, different from each other and from any documented default. |
| `CLIENT_ORIGIN` | Explicit origin(s); `*` is rejected. |
| `APP_URL` | Must be HTTPS when Twilio/Resend is enabled (reset links). |
| `METRICS_TOKEN` | Recommended. Without it `/metrics` is open to anyone who reaches the port. |

`SINGLE_INSTANCE=true` is an explicit acceptance that rate limiting and
idempotency are per-process and reset on restart. Use it only with exactly one
API replica.

### TLS

The `web` image serves plain HTTP on port 80; `deploy/docker-compose.prod.yml`
publishes only that port. `APP_URL`/`CLIENT_ORIGIN` are HTTPS and auth cookies
are `Secure`, so terminate TLS in front of the host (load balancer, Caddy,
Traefik, or nginx with mounted certificates) and forward to `:80`. Upload
requests pass through the web tier with `client_max_body_size 55m`
(`web/nginx.conf`); if you raise `MAX_UPLOAD_MB` above the default 5, raise
that limit in the same change.

## 3. Backups

Run `deploy/backup.sh` from cron/systemd timer on the database host or a
scheduled Kubernetes `CronJob` (it only needs `mongodump` and network access to
the replica set).

```cron
# every 6 hours, keep 14 days locally. Invoke through bash so the schedule does
# not depend on a committed executable bit when the repo is cloned on Linux.
17 */6 * * * bash /opt/shopzy/deploy/backup.sh >> /var/log/shopzy-backup.log 2>&1
```

- Store backups **outside** the database host (object storage) for real DR.
  `backup.sh` supports optional S3 upload when `BACKUP_S3_URI` is set.
- Backups are compressed archives (`mongodump --gzip`). Verify the latest one
  weekly with `deploy/restore.sh --verify` (restores into a scratch database).
- Uplinked media (`UPLOAD_DIR`) is not covered by `mongodump`; with
  `STORAGE_DRIVER=cloudinary` it lives outside the VM, otherwise back that
  volume up separately.

### Retention

| Layer | Retention | Notes |
| --- | --- | --- |
| Hourly oplog / Atlas PITR | 7 days | Preferred first line of recovery. |
| `backup.sh` dumps | 14 days | Off-host copy. |
| Monthly archive | 12 months | Compliance / cold storage. |

## 4. Restore / disaster recovery

Targets: **RPO 6h** (last backup), **RTO 1h** (restore + verify + redeploy).

1. Declare the incident and freeze deploys.
2. Stop API writes (scale to zero or point the LB at a maintenance page).
3. Restore:
   ```bash
   MONGODB_URI="mongodb://new-host:27017/shopzy?replicaSet=rs0" \
     bash deploy/restore.sh /backups/shopzy-2026-12-04T06-00.dump.gz
   ```
   The script refuses to run without `--drop` on a non-empty target, so a
   typo cannot merge into live data.
4. Reconcile indexes: `node dist/scripts/ensure-indexes.js`.
5. Start API pods, then seed the cache TTLs organically (search caches are
   short-lived; no warm-up required).
6. Verify `GET /api/v1/shops?q=coffee` and `GET /readyz`; run the smoke login
   (`POST /auth/login` with a canary account) before restoring traffic.
7. Revoke refresh sessions if the outage was a suspected compromise
   (`db.authstates.deleteMany({ kind: 'session' })`) — every user re-authenticates.

## 5. Monitoring & alerting

Scrape `/metrics` (Prometheus text format). Recommended alerts:

| Metric | Alert |
| --- | --- |
| `shopzy_http_requests_total{status=~"5.."}` rate | > 1% of requests for 5 min |
| `shopzy_http_request_duration_seconds` p95 | > 1s for 10 min |
| `shopzy_background_jobs_queued` | > 500 for 5 min (notification backlog) |
| `shopzy_analytics_events_buffered` | > 5000 (flush is failing) |
| `up{job="shopzy-api"}` | absent for 1 min |
| `/readyz` | non-200 twice in a row |

Every 5xx is also POSTed to `ERROR_WEBHOOK_URL` as JSON with `requestId` and
`traceId`; join those with the structured request logs by either id. Inbound
`traceparent` headers are honoured and echoed, so gateway traces join API logs.

## 6. Incident checklist

1. Check `up`, 5xx rate and latency on the dashboard.
2. `GET /readyz` — database reachable?
3. `docker logs --since 15m <api>` / platform log query, filtered by `traceId`
   from the alert payload.
4. Redis reachable? Rate limit and idempotency failures degrade to in-process
   memory with a warning, but a down Redis also removes cross-replica limits.
5. Mongo primary healthy and disk < 80%?
6. If a bad deploy: roll back the image tag. Index changes are additive-safe;
   only a dropped index needs the previous schema's `ensure-indexes` re-run.

## 7. Idempotent writes

Create endpoints (`POST /shops`, `POST /shops/:id/reviews`,
`POST /shops/:id/price-reports`, `POST /shops/:id/claim`) accept an
`Idempotency-Key` header (8–200 chars of `[A-Za-z0-9._:-]`):

- First 2xx response is cached for 24h and replayed with `Idempotent-Replay: true`.
- A concurrent duplicate gets `409 IDEMPOTENCY_IN_PROGRESS` with `Retry-After`.
- Reusing a key with a different body gets `422 IDEMPOTENCY_KEY_REUSED`.
- 4xx/5xx are not cached, so correcting the request under the same key works.

The browser app sends a deterministic `web-…` key on exactly these four writes
(derived from method, path and JSON body in `web/src/lib/api.ts`), so a retry
after a dropped response replays the original result instead of creating a
second shop, review, report or claim. Any change to the submitted body produces
a new key. Requests that carry no header (e.g. `curl`) keep the plain
non-replay behaviour.
