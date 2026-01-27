#!/bin/bash
# Custom initialization script to properly configure pg_hba.conf
# This fixes the malformed "host all all all" rule that POSTGRES_HOST_AUTH_METHOD adds

set -euo pipefail

PG_HBA_PATH="/var/lib/postgresql/data/pg_hba.conf"

# Wait for pg_hba.conf to be created by PostgreSQL initialization
for i in {1..30}; do
  if [ -f "$PG_HBA_PATH" ]; then
    break
  fi
  if [ $i -eq 30 ]; then
    echo "ERROR: pg_hba.conf not found after 30 seconds"
    exit 1
  fi
  sleep 1
done

# Remove the malformed rule that POSTGRES_HOST_AUTH_METHOD adds
if grep -q "^host all all all" "$PG_HBA_PATH"; then
  echo "Removing malformed 'host all all all' rule..."
  grep -v "^host all all all" "$PG_HBA_PATH" > "${PG_HBA_PATH}.tmp"
  mv "${PG_HBA_PATH}.tmp" "$PG_HBA_PATH"
fi

# Ensure proper rules exist for external connections
AUTH_METHOD="${POSTGRES_HOST_AUTH_METHOD:-scram-sha-256}"

# Update 127.0.0.1/32 rule to use password auth instead of trust
sed -i "s/^host\s\+all\s\+all\s\+127\.0\.0\.1\/32\s\+trust$/host    all             all             127.0.0.1\/32            ${AUTH_METHOD}/" "$PG_HBA_PATH" || true

# Add proper rules for external connections if they don't exist
if ! grep -qE "^host\s+all\s+all\s+0\.0\.0\.0/0\s+${AUTH_METHOD}" "$PG_HBA_PATH"; then
  echo "host    all             all             0.0.0.0/0               ${AUTH_METHOD}" >> "$PG_HBA_PATH"
fi

if ! grep -qE "^host\s+all\s+all\s+::/0\s+${AUTH_METHOD}" "$PG_HBA_PATH"; then
  echo "host    all             all             ::/0                    ${AUTH_METHOD}" >> "$PG_HBA_PATH"
fi

echo "✓ pg_hba.conf configured successfully"
