#!/usr/bin/env bash
# SHOPZY MongoDB backup. Safe to run from cron.
#
#   MONGODB_URI="mongodb+srv://..." BACKUP_DIR=/backups ./deploy/backup.sh
#
# Optional: BACKUP_S3_URI=s3://bucket/shopzy to upload after a successful dump
# (requires the AWS CLI and credentials in the environment).
set -euo pipefail

: "${MONGODB_URI:?MONGODB_URI is required}"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y-%m-%dT%H-%M)"

# Preflight the off-host copy. The optional compose helper runs the mongo:7
# image, which ships mongodump but NOT the AWS CLI; without this check the run
# would dump successfully and then die on upload, leaving what looks like a
# backup on the host and none off it.
if [ -n "${BACKUP_S3_URI:-}" ] && ! command -v aws >/dev/null 2>&1; then
  echo "[backup] ERROR: BACKUP_S3_URI is set but the AWS CLI is not installed." >&2
  echo "[backup] Install awscli and credentials on this host, or run the backup" >&2
  echo "[backup] from a machine that has both, and leave BACKUP_S3_URI unset here." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

echo "[backup] dumping to $workdir"
mongodump --uri="$MONGODB_URI" --gzip --out="$workdir"

archive="$BACKUP_DIR/shopzy-$STAMP.dump.gz"
tar -czf "$archive" -C "$workdir" .
chmod 600 "$archive"

# A truncated dump is the worst failure mode: verify the archive is non-empty
# and readable before rotating anything out.
if [ ! -s "$archive" ]; then
  echo "[backup] ERROR: archive is empty" >&2
  exit 1
fi
tar -tzf "$archive" >/dev/null
echo "[backup] wrote $archive ($(du -h "$archive" | cut -f1))"

if [ -n "${BACKUP_S3_URI:-}" ]; then
  echo "[backup] uploading to $BACKUP_S3_URI"
  aws s3 cp "$archive" "$BACKUP_S3_URI/$(basename "$archive")"
fi

# Local pruning happens after the off-host copy (when configured).
find "$BACKUP_DIR" -name 'shopzy-*.dump.gz' -type f -mtime +"$RETENTION_DAYS" -print -delete
echo "[backup] done"
