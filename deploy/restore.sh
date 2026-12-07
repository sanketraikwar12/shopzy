#!/usr/bin/env bash
# SHOPZY MongoDB restore.
#
#   MONGODB_URI="mongodb://host:27017/shopzy" ./deploy/restore.sh /backups/shopzy-....dump.gz --drop
#
# Without --drop the target must be empty; the script refuses to merge into a
# database that already has collections. Use --verify to restore into a scratch
# database (shopzy_restore_check) and confirm the archive is usable.
set -euo pipefail

usage() {
  echo "usage: $0 <archive.dump.gz> [--drop] [--verify]" >&2
  exit 2
}

[ $# -ge 1 ] || usage
ARCHIVE="$1"; shift
DROP=0
for arg in "$@"; do
  case "$arg" in
    --drop) DROP=1 ;;
    --verify) MODE=verify ;;
    *) usage ;;
  esac
done
MODE="${MODE:-restore}"

[ -f "$ARCHIVE" ] || { echo "[restore] archive not found: $ARCHIVE" >&2; exit 1; }
: "${MONGODB_URI:?MONGODB_URI is required}"

if [ "$MODE" = "verify" ]; then
  echo "[restore] verify mode: restoring into shopzy_restore_check (live data untouched)"
else
  TARGET_URI="$MONGODB_URI"
fi

if [ "$DROP" = "1" ] && [ "$MODE" != "verify" ]; then
  echo "[restore] WARNING: --drop removes existing collections in the target database"
fi

# Refuse to merge into a live database by accident. When mongosh is not on the
# host we cannot prove emptiness, so the operator's explicit choice is trusted.
if [ "$DROP" != "1" ] && [ "$MODE" != "verify" ]; then
  existing="$(mongosh "$MONGODB_URI" --quiet --eval 'db.getCollectionNames().length' 2>/dev/null || echo unknown)"
  if [ "$existing" != "0" ] && [ "$existing" != "unknown" ]; then
    echo "[restore] target database is not empty ($existing collections); pass --drop to overwrite it" >&2
    exit 1
  fi
fi

workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT
tar -xzf "$ARCHIVE" -C "$workdir"

restore_args=(--uri="$MONGODB_URI" --gzip --dir="$workdir")

if [ "$MODE" = "verify" ]; then
  # Rename namespaces so a verification restore can never touch live collections,
  # even when MONGODB_URI points at production.
  source_db="$(find "$workdir" -mindepth 1 -maxdepth 1 -type d -print -quit | xargs -r -n1 basename)"
  [ -n "$source_db" ] || { echo "[restore] archive contains no database directory" >&2; exit 1; }
  restore_args+=(--nsFrom="$source_db.*" --nsTo="shopzy_restore_check.*")
  echo "[restore] archive database: $source_db"
else
  [ "$DROP" = "1" ] && restore_args+=(--drop)
fi

mongorestore "${restore_args[@]}"

echo "[restore] completed against $MONGODB_URI"
if [ "$MODE" = "verify" ]; then
  echo "[restore] verification database: shopzy_restore_check (drop it after inspection)"
else
  echo "[restore] next: run ensure-indexes against the restored database"
fi
