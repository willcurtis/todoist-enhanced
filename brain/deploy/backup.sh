#!/bin/sh
set -eu
cd /opt/brain
umask 077
mkdir -p backups
stamp=$(date -u +%Y%m%dT%H%M%SZ)
file="backups/brain-$stamp.dump"
# Custom-format pg_dump is transaction-consistent; never copy a live data directory.
docker compose exec -T --interactive=false db pg_dump -U brain -d brain -Fc > "$file.tmp"
mv "$file.tmp" "$file"
find backups -name 'brain-*.dump' -mtime +14 -delete
