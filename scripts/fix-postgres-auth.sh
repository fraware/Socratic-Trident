#!/bin/bash
# Fix PostgreSQL authentication by resetting user password
# This is a workaround when POSTGRES_HOST_AUTH_METHOD doesn't work as expected

set -euo pipefail

CONTAINER_NAME="${POSTGRES_CONTAINER:-socratic-trident-postgres}"
DB_USER="${DB_USER:-trident}"
DB_PASSWORD="${DB_PASSWORD:-trident_dev}"
DB_NAME="${DB_NAME:-trident}"

echo "Fixing PostgreSQL authentication..."
echo ""

# Check if container is running
if ! docker ps --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
  echo "✗ ERROR: Container '$CONTAINER_NAME' is not running"
  exit 1
fi

# Wait for database to be ready
echo "Waiting for database to be ready..."
# When POSTGRES_USER is set, that user becomes the superuser (not 'postgres')
SUPERUSER="$DB_USER"
for i in {1..30}; do
  if docker exec "$CONTAINER_NAME" pg_isready -U "$SUPERUSER" >/dev/null 2>&1; then
    break
  fi
  if [ $i -eq 30 ]; then
    echo "✗ ERROR: Database did not become ready"
    exit 1
  fi
  sleep 1
done

# Reset the user password using ALTER USER
# When POSTGRES_USER is set, that user is the superuser
echo "Resetting password for user '$DB_USER'..."
# Use single quotes around password to avoid shell expansion issues
docker exec "$CONTAINER_NAME" psql -U "$SUPERUSER" -c "ALTER USER \"$DB_USER\" WITH PASSWORD '$DB_PASSWORD';" 2>&1
RESET_EXIT=$?

if [ $RESET_EXIT -ne 0 ]; then
  echo "⚠ ALTER USER failed, attempting to create user if it doesn't exist..."
  docker exec "$CONTAINER_NAME" psql -U "$SUPERUSER" -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_user WHERE usename = '$DB_USER') THEN CREATE USER \"$DB_USER\" WITH PASSWORD '$DB_PASSWORD'; END IF; END \$\$;" 2>&1 || true
  docker exec "$CONTAINER_NAME" psql -U "$SUPERUSER" -c "GRANT ALL PRIVILEGES ON DATABASE \"$DB_NAME\" TO \"$DB_USER\";" 2>&1 || true
  # Try ALTER again after creating
  docker exec "$CONTAINER_NAME" psql -U "$SUPERUSER" -c "ALTER USER \"$DB_USER\" WITH PASSWORD '$DB_PASSWORD';" 2>&1 || true
fi

# Verify the password works
echo "Verifying password reset..."
if docker exec -e PGPASSWORD="$DB_PASSWORD" "$CONTAINER_NAME" psql -U "$DB_USER" -d "$DB_NAME" -c "SELECT 1;" >/dev/null 2>&1; then
  echo "✓ Password reset successful - connection works from container"
else
  echo "✗ ERROR: Password reset failed - connection still doesn't work"
  exit 1
fi

# Check and fix pg_hba.conf if needed
echo "Checking pg_hba.conf configuration..."
PG_HBA_PATH="/var/lib/postgresql/data/pg_hba.conf"
PG_HBA_CONTENT=$(docker exec "$CONTAINER_NAME" sh -c "cat $PG_HBA_PATH 2>/dev/null" || echo "")

# Check if valid rules exist (PostgreSQL 16 uses scram-sha-256 by default)
HAS_VALID_RULE=false
if echo "$PG_HBA_CONTENT" | grep -qE "host\s+all\s+all\s+0\.0\.0\.0/0\s+(md5|scram-sha-256)"; then
  HAS_VALID_RULE=true
fi
if echo "$PG_HBA_CONTENT" | grep -qE "host\s+all\s+all\s+::/0\s+(md5|scram-sha-256)"; then
  HAS_VALID_RULE=true
fi

# Determine authentication method (PostgreSQL 16 defaults to scram-sha-256)
AUTH_METHOD="scram-sha-256"
if docker exec "$CONTAINER_NAME" psql -U "$SUPERUSER" -c "SHOW password_encryption;" 2>/dev/null | grep -q "md5"; then
  AUTH_METHOD="md5"
fi

if [ "$HAS_VALID_RULE" = "true" ]; then
  echo "✓ pg_hba.conf appears to allow password authentication from external hosts"
else
  echo "⚠ pg_hba.conf may not allow external connections"
  echo "  Cleaning up malformed rules and adding correct authentication rules..."
  
  # Remove any malformed or duplicate rules (lines with "host all all" that don't have proper IP/mask)
  # We'll create a backup first, then filter out problematic lines
  docker exec "$CONTAINER_NAME" sh -c "cp $PG_HBA_PATH ${PG_HBA_PATH}.backup" 2>/dev/null || true
  
  # Remove lines that match "host all all" but don't have proper CIDR notation (0.0.0.0/0 or ::/0)
  # Keep only lines that are properly formatted
  docker exec "$CONTAINER_NAME" sh -c "grep -vE '^host\s+all\s+all\s+(all|[^0:]|0\.0\.0\.0/[^0]|::/[^0])' $PG_HBA_PATH > ${PG_HBA_PATH}.tmp && mv ${PG_HBA_PATH}.tmp $PG_HBA_PATH" 2>/dev/null || true
  
  # Remove any existing duplicate rules for 0.0.0.0/0 and ::/0
  docker exec "$CONTAINER_NAME" sh -c "grep -vE '^host\s+all\s+all\s+(0\.0\.0\.0/0|::/0)\s+(md5|scram-sha-256)' $PG_HBA_PATH > ${PG_HBA_PATH}.tmp && mv ${PG_HBA_PATH}.tmp $PG_HBA_PATH" 2>/dev/null || true
  
  # Append correct authentication rules for IPv4 and IPv6 (with proper spacing)
  docker exec "$CONTAINER_NAME" sh -c "echo 'host    all             all             0.0.0.0/0               $AUTH_METHOD' >> $PG_HBA_PATH" 2>&1 || true
  docker exec "$CONTAINER_NAME" sh -c "echo 'host    all             all             ::/0                    $AUTH_METHOD' >> $PG_HBA_PATH" 2>&1 || true
  
  # Also update 127.0.0.1/32 rule to use password auth instead of trust
  docker exec "$CONTAINER_NAME" sh -c "sed -i 's/^host\s\+all\s\+all\s\+127\.0\.0\.1\/32\s\+trust$/host    all             all             127.0.0.1\/32            $AUTH_METHOD/' $PG_HBA_PATH" 2>/dev/null || true
  
  # Verify the file is still valid by checking syntax
  echo "  Verifying pg_hba.conf syntax..."
  if docker exec "$CONTAINER_NAME" sh -c "pg_ctl reload -D /var/lib/postgresql/data" >/dev/null 2>&1; then
    echo "  ✓ Configuration reloaded successfully"
  else
    echo "  ⚠ Reload failed, attempting alternative reload method..."
    docker exec "$CONTAINER_NAME" sh -c "psql -U \"$SUPERUSER\" -c 'SELECT pg_reload_conf();'" >/dev/null 2>&1 || true
  fi
  
  echo "  Waiting 3 seconds for changes to take effect..."
  sleep 3
  
  # Verify rules were added correctly
  UPDATED_CONTENT=$(docker exec "$CONTAINER_NAME" sh -c "cat $PG_HBA_PATH 2>/dev/null" || echo "")
  if echo "$UPDATED_CONTENT" | grep -qE "host\s+all\s+all\s+0\.0\.0\.0/0\s+md5"; then
    echo "  ✓ IPv4 rule added successfully"
  else
    echo "  ✗ IPv4 rule may not have been added correctly"
  fi
  if echo "$UPDATED_CONTENT" | grep -qE "host\s+all\s+all\s+::/0\s+md5"; then
    echo "  ✓ IPv6 rule added successfully"
  else
    echo "  ✗ IPv6 rule may not have been added correctly"
  fi
fi

# Test connection from host
echo "Testing connection from host..."
HOST_CONNECTION_WORKS=false
if command -v psql >/dev/null 2>&1; then
  if PGPASSWORD="$DB_PASSWORD" psql -h 127.0.0.1 -p 5432 -U "$DB_USER" -d "$DB_NAME" -c "SELECT 1;" >/dev/null 2>&1; then
    echo "✓ Connection from host works!"
    HOST_CONNECTION_WORKS=true
  elif PGPASSWORD="$DB_PASSWORD" psql -h localhost -p 5432 -U "$DB_USER" -d "$DB_NAME" -c "SELECT 1;" >/dev/null 2>&1; then
    echo "✓ Connection from host works (via localhost)!"
    HOST_CONNECTION_WORKS=true
  else
    echo "⚠ Connection from host still fails"
    echo ""
    echo "  Attempting to get detailed error:"
    PGPASSWORD="$DB_PASSWORD" psql -h 127.0.0.1 -p 5432 -U "$DB_USER" -d "$DB_NAME" -c "SELECT 1;" 2>&1 | head -3 || true
    echo ""
    echo "  Showing pg_hba.conf contents (last 15 lines):"
    docker exec "$CONTAINER_NAME" sh -c "tail -15 $PG_HBA_PATH" 2>/dev/null || echo "  (Could not read pg_hba.conf)"
    echo ""
    
    # Check if PostgreSQL is actually listening on the right address
    echo "  Checking PostgreSQL listen_addresses:"
    docker exec "$CONTAINER_NAME" psql -U "$SUPERUSER" -c "SHOW listen_addresses;" 2>/dev/null || echo "    (Could not query)"
    echo ""
    
    # Suggest restart if reload didn't work
    if [ "$HAS_VALID_RULE" = "false" ]; then
      echo "  ⚠ Configuration was updated but connection still fails."
      echo "  PostgreSQL may need a restart for pg_hba.conf changes to take effect."
      echo ""
      echo "  Try restarting the container:"
      echo "    docker restart $CONTAINER_NAME"
      echo "    bash scripts/wait-for-db.sh"
      echo ""
      echo "  Or recreate the container with POSTGRES_HOST_AUTH_METHOD set from the start:"
      echo "    docker-compose down -v"
      echo "    docker-compose up postgres -d"
      echo "    bash scripts/wait-for-db.sh"
    fi
  fi
else
  echo "⚠ psql not found on host - cannot test host connection"
  echo "  Configuration has been updated. Try connecting manually to verify."
fi

echo ""
if [ "$HOST_CONNECTION_WORKS" = "true" ]; then
  echo "✓ Authentication fixed successfully!"
  echo ""
  echo "You can now run migrations:"
  echo "  export DATABASE_URL=\"postgresql://${DB_USER}:${DB_PASSWORD}@127.0.0.1:5432/${DB_NAME}\""
  echo "  pnpm db:migrate"
else
  echo "⚠ Manual fixes did not resolve the issue."
  echo ""
  echo "This may be a Windows/Docker Desktop networking issue where connections from"
  echo "the host appear to come from a different IP address than expected."
  echo ""
  echo "Try these solutions:"
  echo ""
  echo "1. Use Prisma directly (may work even if psql doesn't):"
  echo "   export DATABASE_URL=\"postgresql://${DB_USER}:${DB_PASSWORD}@127.0.0.1:5432/${DB_NAME}\""
  echo "   pnpm db:migrate"
  echo ""
  echo "2. Recreate the container and run fix script:"
  echo "   docker-compose down -v  # WARNING: This deletes all data"
  echo "   docker-compose up postgres -d"
  echo "   bash scripts/wait-for-db.sh"
  echo "   bash scripts/fix-postgres-auth.sh"
  echo ""
  echo "3. Use WSL2 or a Linux VM for local development (avoids Windows networking issues)"
  echo ""
  echo "4. Check PostgreSQL logs for detailed error:"
  echo "   docker logs $CONTAINER_NAME --tail 50"
fi
