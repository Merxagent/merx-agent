#!/bin/sh
# Daily snapshot of the data store: listings, sales, Studio agents and private-sale announcements.
# Snapshots older than 30 days are removed.
set -e
cd /opt/agent-market
mkdir -p backups
tar -czf "backups/data-$(date -u +%Y%m%d).tgz" data
chmod 600 backups/data-*.tgz
find backups -maxdepth 1 -name 'data-*.tgz' -mtime +30 -delete
