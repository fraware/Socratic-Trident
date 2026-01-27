#!/bin/bash
# Diagnose PostgreSQL configuration and connection issues

set -euo pipefail

CONTAINER_NAME="${POSTGRES_CONTAINER:-socratic-trident-postgres}"
DB_USER="${DB_USER:-trident}"
DB_PASSWORD="${DB_PASSWORD:-trident_dev}"
DB_NAME="${DB_NAME:-trident}"

echo "=== PostgreSQL Connection Diagnostics ==="
echo ""

echo "1. Container Status:"
docker ps --filter "name=$CONTAINER_NAME" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
echo ""

echo "2. Environment Variables:"
docker exec "$CONTAINER_NAME" env | grep POSTGRES || echo "  (No POSTGRES env vars found)"
echo ""

echo "3. PostgreSQL Configuration (pg_hba.conf):"
PG_HBA_PATH="/var/lib/postgresql/data/pg_hba.conf"
# Try reading pg_hba.conf
PG_HBA_CONTENT=$(docker exec "$CONTAINER_NAME" sh -c "cat $PG_HBA_PATH 2>/dev/null" || echo "")
if [ -n "$PG_HBA_CONTENT" ]; then
  echo "$PG_HBA_CONTENT" | head -20
  echo ""
  echo "  Checking for md5 authentication rules:"
  if echo "$PG_HBA_CONTENT" | grep -qE "host.*all.*all.*0\.0\.0\.0/0.*md5|host.*all.*all.*::/0.*md5"; then
    echo "  ✓ Found md5 authentication rules for external hosts"
  else
    echo "  ✗ No md5 authentication rules found for external hosts (0.0.0.0/0 or ::/0)"
    echo "  This explains why host connections fail"
  fi
else
  echo "  (Could not read pg_hba.conf)"
fi
echo ""

echo "3b. Checking pg_hba.conf location:"
docker exec "$CONTAINER_NAME" sh -c "ls -la /var/lib/postgresql/data/pg_hba.conf 2>/dev/null || find /var/lib/postgresql/data -name pg_hba.conf 2>/dev/null | head -1"
echo ""

echo "4. PostgreSQL listen_addresses:"
docker exec "$CONTAINER_NAME" psql -U "$DB_USER" -d "$DB_NAME" -c "SHOW listen_addresses;" 2>/dev/null || echo "  (Could not query)"
echo ""

echo "4b. Checking user exists and password status:"
# When POSTGRES_USER is set, that user is the superuser (not 'postgres')
SUPERUSER="$DB_USER"
docker exec "$CONTAINER_NAME" psql -U "$SUPERUSER" -c "SELECT usename, passwd IS NOT NULL as has_password FROM pg_shadow WHERE usename='$DB_USER';" 2>/dev/null || echo "  (Could not query user info)"
echo ""

echo "4c. Attempting to reset password (may help if user was created before POSTGRES_HOST_AUTH_METHOD):"
docker exec "$CONTAINER_NAME" psql -U "$SUPERUSER" -c "ALTER USER \"$DB_USER\" WITH PASSWORD '$DB_PASSWORD';" 2>&1 | grep -v "ALTER ROLE" || echo "  (Password reset attempted)"
echo ""


echo "5. Testing connection from inside container:"
if docker exec -e PGPASSWORD="$DB_PASSWORD" "$CONTAINER_NAME" psql -U "$DB_USER" -d "$DB_NAME" -c "SELECT version();" >/dev/null 2>&1; then
  echo "  ✓ Container connection works"
else
  echo "  ✗ Container connection failed"
fi
echo ""

echo "6. Testing connection from host (localhost):"
if command -v psql >/dev/null 2>&1; then
  if PGPASSWORD="$DB_PASSWORD" psql -h localhost -p 5432 -U "$DB_USER" -d "$DB_NAME" -c "SELECT version();" >/dev/null 2>&1; then
    echo "  ✓ Host connection via localhost works"
  else
    echo "  ✗ Host connection via localhost failed"
    echo "  Error details:"
    PGPASSWORD="$DB_PASSWORD" psql -h localhost -p 5432 -U "$DB_USER" -d "$DB_NAME" -c "SELECT version();" 2>&1 | head -5 || true
    echo ""
    echo "  Trying 127.0.0.1 instead (Windows workaround):"
    if PGPASSWORD="$DB_PASSWORD" psql -h 127.0.0.1 -p 5432 -U "$DB_USER" -d "$DB_NAME" -c "SELECT version();" >/dev/null 2>&1; then
      echo "  ✓ Host connection via 127.0.0.1 works!"
      echo "  Use DATABASE_URL with 127.0.0.1 instead of localhost"
    else
      echo "  ✗ Host connection via 127.0.0.1 also failed"
    fi
  fi
else
  echo "  ⚠ psql not found on host - cannot test"
fi
echo ""

echo "7. Container logs (last 20 lines):"
docker logs "$CONTAINER_NAME" --tail 20
echo ""

echo "=== End Diagnostics ==="
