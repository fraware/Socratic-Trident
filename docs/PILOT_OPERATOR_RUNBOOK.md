# Pilot Operator Runbook

This runbook provides step-by-step instructions for operating the Socratic Trident pilot deployment. It is designed for operators who may not be familiar with the codebase.

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Initial Deployment](#initial-deployment)
3. [Updating the Deployment](#updating-the-deployment)
4. [Rolling Back](#rolling-back)
5. [Token and Key Rotation](#token-and-key-rotation)
6. [Backup and Restore](#backup-and-restore)
7. [Incident Response](#incident-response)
8. [Monitoring and Health Checks](#monitoring-and-health-checks)
9. [Troubleshooting](#troubleshooting)

## Prerequisites

### Required Tools

- Docker (version 20.10+)
- Docker Compose (v2 recommended, v1 supported)
- Bash shell
- `curl` for health checks
- `sudo` access (for key management and backups)

### Required Knowledge

- Basic Docker commands (`docker ps`, `docker logs`)
- Basic shell commands (`cd`, `ls`, `cat`)
- Understanding of environment variables

### Access Requirements

- SSH access to the pilot VM
- Read access to `/etc/socratic-trident/secrets.env` (for key rotation)
- Write access to backup storage location

## Initial Deployment

### Step 1: Prepare Environment

```bash
# Navigate to repository root
cd /path/to/Socratic-Trident

# Navigate to compose directory
cd infra/compose
```

### Step 2: Configure Environment Variables

```bash
# Copy example environment file
cp .env.pilot.example .env

# Edit .env file with your configuration
nano .env  # or use your preferred editor
```

**Required variables for production:**
- `DATABASE_URL`: PostgreSQL connection string
- `ALLOWED_ORIGINS`: Comma-separated list of allowed CORS origins
- `LEDGER_PUBKEY_ED25519`: Ed25519 public key (see [Key Generation](#generating-keys))
- `LEDGER_SECRETKEY_ED25519`: Ed25519 secret key (see [Key Generation](#generating-keys))
- `AUTH_TOKENS`: Comma-separated Bearer tokens (if `AUTH_ENABLED=true`)

**See `infra/compose/.env.pilot.example` for all available options.**

### Step 3: Generate Ledger Keys (First Time Only)

```bash
# Generate Ed25519 keys for ledger
sudo ./infra/scripts/gen_keys_ed25519.sh | sudo tee -a /etc/socratic-trident/secrets.env

# Set secure permissions
sudo chmod 600 /etc/socratic-trident/secrets.env
sudo chown root:root /etc/socratic-trident/secrets.env
```

**Note:** If keys are stored in `/etc/socratic-trident/secrets.env`, source them in your `.env` file or load them manually.

### Step 4: Deploy the Stack

```bash
# Use the convenience script
./infra/scripts/pilot_up.sh

# Or manually:
docker compose -f docker-compose.pilot.yml --env-file .env up -d --build
```

### Step 5: Verify Deployment

```bash
# Check all services are running
docker compose -f docker-compose.pilot.yml ps

# Check health endpoints
curl http://localhost/health          # Caddy health
curl http://localhost/api/health      # API health
curl http://localhost/ledger/health   # Ledger health

# Check logs for errors
docker compose -f docker-compose.pilot.yml logs --tail=50
```

**Expected output:** All services should show `healthy` status, and health endpoints should return `200 OK`.

## Updating the Deployment

### Standard Update Procedure

```bash
# Navigate to compose directory
cd infra/compose

# Pull latest code (if using git)
cd ../..
git pull
cd infra/compose

# Rebuild and restart services
docker compose -f docker-compose.pilot.yml --env-file .env up -d --build

# Wait for services to be healthy
docker compose -f docker-compose.pilot.yml ps

# Verify health
curl http://localhost/health
curl http://localhost/api/health
curl http://localhost/ledger/health
```

### Update with Zero Downtime (Rolling Update)

For zero-downtime updates, update services one at a time:

```bash
# 1. Update UI (no dependencies)
docker compose -f docker-compose.pilot.yml --env-file .env up -d --build ui

# 2. Update Ledger (independent service)
docker compose -f docker-compose.pilot.yml --env-file .env up -d --build ledger

# 3. Update API (depends on postgres, but postgres is unchanged)
docker compose -f docker-compose.pilot.yml --env-file .env up -d --build api

# 4. Update Caddy (reverse proxy, update last)
docker compose -f docker-compose.pilot.yml --env-file .env up -d --build caddy

# Verify all services
docker compose -f docker-compose.pilot.yml ps
```

**Note:** Database migrations run automatically when the API container starts (if `RUN_MIGRATIONS=true`).

### Updating Environment Variables

```bash
# 1. Edit .env file
nano infra/compose/.env

# 2. Restart affected services
docker compose -f infra/compose/docker-compose.pilot.yml --env-file infra/compose/.env restart api ledger

# Or restart all services
docker compose -f infra/compose/docker-compose.pilot.yml --env-file infra/compose/.env restart
```

**Important:** Some environment variable changes require a full rebuild (e.g., `VITE_*` variables for UI). In that case, use `up -d --build` instead of `restart`.

## Rolling Back

### Rollback to Previous Version

```bash
# Navigate to compose directory
cd infra/compose

# Option 1: Rollback via git (if using version control)
cd ../..
git checkout <previous-commit-hash>
cd infra/compose

# Rebuild and restart
docker compose -f docker-compose.pilot.yml --env-file .env up -d --build

# Option 2: Rollback specific service
docker compose -f docker-compose.pilot.yml --env-file .env up -d --build api:previous-tag
```

### Rollback Database Migrations

**Warning:** Rolling back database migrations can cause data loss. Only do this if absolutely necessary.

```bash
# 1. Stop API service
docker compose -f docker-compose.pilot.yml stop api

# 2. Connect to postgres container
docker exec -it trident-pilot-postgres psql -U trident -d trident

# 3. Manually rollback migrations (see Prisma migration history)
# This requires knowledge of the migration structure
# Consult with the development team before proceeding

# 4. Restart API with previous code version
docker compose -f docker-compose.pilot.yml --env-file .env up -d --build api
```

**Note:** For production, consider restoring from backup instead of rolling back migrations.

## Token and Key Rotation

### Rotating AUTH_TOKENS

```bash
# 1. Edit .env file
nano infra/compose/.env

# 2. Update AUTH_TOKENS (comma-separated list)
# Example: AUTH_TOKENS=old-token-1,old-token-2,new-token-1,new-token-2

# 3. Restart API service
docker compose -f infra/compose/docker-compose.pilot.yml --env-file infra/compose/.env restart api

# 4. Verify API is healthy
curl http://localhost/api/health

# 5. After verification, remove old tokens from AUTH_TOKENS
nano infra/compose/.env
# Update: AUTH_TOKENS=new-token-1,new-token-2

# 6. Restart API again
docker compose -f infra/compose/docker-compose.pilot.yml --env-file infra/compose/.env restart api
```

**Best Practice:** Add new tokens alongside old tokens, verify they work, then remove old tokens. This prevents service interruption.

### Rotating Ledger Ed25519 Keys

**Warning:** Key rotation creates a new ledger identity. Historical Signed Tree Heads (STHs) signed with old keys remain valid, but new STHs will use the new key.

```bash
# 1. Backup current keys
sudo cp /etc/socratic-trident/secrets.env /etc/socratic-trident/secrets.env.backup.$(date +%Y%m%d)

# 2. Generate new key pair
sudo ./infra/scripts/gen_keys_ed25519.sh > /tmp/new_keys.txt

# 3. Review new keys (DO NOT commit or paste anywhere)
cat /tmp/new_keys.txt

# 4. Update secrets file
sudo nano /etc/socratic-trident/secrets.env
# Replace old keys with new keys from /tmp/new_keys.txt

# 5. Update .env file (if keys are loaded from secrets.env, skip this)
nano infra/compose/.env
# Update LEDGER_PUBKEY_ED25519 and LEDGER_SECRETKEY_ED25519

# 6. Restart ledger service
docker compose -f infra/compose/docker-compose.pilot.yml --env-file infra/compose/.env restart ledger

# 7. Verify new keys are in use
curl http://localhost/ledger/v1/sth
# Check that the response contains the new public key

# 8. Clean up temporary files
rm /tmp/new_keys.txt
```

**See `docs/KEY_MANAGEMENT.md` for detailed key management procedures.**

## Backup and Restore

### Creating Backups

Use the provided backup script:

```bash
# Run backup script
sudo ./infra/scripts/backup.sh /path/to/backup/directory

# Example:
sudo ./infra/scripts/backup.sh /backups/socratic-trident/$(date +%Y%m%d-%H%M%S)
```

**What gets backed up:**
- PostgreSQL database (via `pg_dump`)
- Ledger log volume (JSONL file)

**Backup frequency:** Daily backups are recommended. Set up a cron job:

```bash
# Add to crontab (runs daily at 2 AM)
sudo crontab -e
# Add:
0 2 * * * /path/to/Socratic-Trident/infra/scripts/backup.sh /backups/socratic-trident/$(date +\%Y\%m\%d)
```

### Restoring from Backup

```bash
# Run restore script
sudo ./infra/scripts/restore.sh /path/to/backup/directory

# Example:
sudo ./infra/scripts/restore.sh /backups/socratic-trident/20260115-020000
```

**Warning:** Restore will stop services, replace data, and restart services. This causes downtime.

**Restore procedure:**
1. Stop all services
2. Restore PostgreSQL database
3. Restore ledger log volume
4. Restart services
5. Verify health

**See `infra/scripts/backup.sh` and `infra/scripts/restore.sh` for detailed implementation.**

## Incident Response

### 5xx Error Spike

**Symptoms:**
- High rate of 5xx HTTP errors
- API or Ledger returning errors
- Health checks failing

**Response:**

```bash
# 1. Check service status
docker compose -f infra/compose/docker-compose.pilot.yml ps

# 2. Check logs for errors
docker compose -f infra/compose/docker-compose.pilot.yml logs --tail=100 api
docker compose -f infra/compose/docker-compose.pilot.yml logs --tail=100 ledger

# 3. Check database connectivity
docker exec trident-pilot-postgres pg_isready -U trident

# 4. Check resource usage
docker stats trident-pilot-api trident-pilot-ledger trident-pilot-postgres

# 5. If API is failing, restart it
docker compose -f infra/compose/docker-compose.pilot.yml restart api

# 6. If Ledger is failing, restart it
docker compose -f infra/compose/docker-compose.pilot.yml restart ledger

# 7. If issues persist, check database
docker exec -it trident-pilot-postgres psql -U trident -d trident -c "SELECT COUNT(*) FROM sessions;"
```

**Escalation:** If restarting doesn't resolve the issue, check:
- Database disk space: `df -h`
- Container resource limits
- Recent code changes or deployments
- External dependencies (model providers, etc.)

### Ledger Service Failure

**Symptoms:**
- `/ledger/health` returns 5xx or timeout
- Ledger container is `unhealthy` or `exited`
- API cannot submit commitments to ledger

**Response:**

```bash
# 1. Check ledger container status
docker ps -a | grep trident-pilot-ledger

# 2. Check ledger logs
docker logs --tail=100 trident-pilot-ledger

# 3. Check ledger log file permissions
docker exec trident-pilot-ledger ls -la /app/data/log.jsonl

# 4. Check ledger keys are set
docker exec trident-pilot-ledger env | grep LEDGER

# 5. Restart ledger service
docker compose -f infra/compose/docker-compose.pilot.yml restart ledger

# 6. If restart fails, check volume mount
docker volume inspect trident_net_ledger_data

# 7. Verify ledger health
curl http://localhost/ledger/health
```

**Common causes:**
- Missing or invalid Ed25519 keys
- Ledger log file permissions issue
- Volume mount failure
- Out of disk space

**Recovery:** If ledger log is corrupted, you may need to restore from backup (see [Backup and Restore](#backup-and-restore)).

### Database Failure

**Symptoms:**
- API returning database connection errors
- PostgreSQL container is `unhealthy` or `exited`
- `/api/health` returns 5xx

**Response:**

```bash
# 1. Check postgres container status
docker ps -a | grep trident-pilot-postgres

# 2. Check postgres logs
docker logs --tail=100 trident-pilot-postgres

# 3. Check database connectivity
docker exec trident-pilot-postgres pg_isready -U trident

# 4. Check disk space
df -h
docker exec trident-pilot-postgres df -h /var/lib/postgresql/data

# 5. Check postgres process
docker exec trident-pilot-postgres ps aux | grep postgres

# 6. Restart postgres (if safe)
docker compose -f infra/compose/docker-compose.pilot.yml restart postgres

# 7. If restart fails, check volume
docker volume inspect trident_net_postgres_data

# 8. Verify database after restart
docker exec trident-pilot-postgres psql -U trident -d trident -c "SELECT 1;"
```

**Warning:** If the database is corrupted, you may need to restore from backup. Do not restart postgres if you suspect data corruption without consulting the development team.

**Recovery:** Restore from backup (see [Backup and Restore](#backup-and-restore)).

### Caddy/Reverse Proxy Failure

**Symptoms:**
- Cannot access UI, API, or Ledger endpoints
- Caddy container is `unhealthy` or `exited`
- Port 80/443 not responding

**Response:**

```bash
# 1. Check caddy container status
docker ps -a | grep trident-pilot-caddy

# 2. Check caddy logs
docker logs --tail=100 trident-pilot-caddy

# 3. Check port bindings
docker port trident-pilot-caddy

# 4. Restart caddy
docker compose -f infra/compose/docker-compose.pilot.yml restart caddy

# 5. Verify caddy health
curl http://localhost/health
```

**Note:** Caddy failures are usually non-critical if backend services are healthy. Users can access services directly via internal ports (not recommended for production).

## Monitoring and Health Checks

### Health Check Endpoints

- **Caddy:** `http://localhost/health`
- **API:** `http://localhost/api/health` or `http://localhost/v1/health`
- **Ledger:** `http://localhost/ledger/health`

### Service Status

```bash
# Check all services
docker compose -f infra/compose/docker-compose.pilot.yml ps

# Check specific service
docker ps | grep trident-pilot-api
```

### Log Monitoring

```bash
# Follow all logs
docker compose -f infra/compose/docker-compose.pilot.yml logs -f

# Follow specific service
docker compose -f infra/compose/docker-compose.pilot.yml logs -f api

# Check recent errors
docker compose -f infra/compose/docker-compose.pilot.yml logs --tail=100 | grep -i error
```

### Resource Monitoring

```bash
# Check container resource usage
docker stats trident-pilot-api trident-pilot-ledger trident-pilot-postgres trident-pilot-caddy

# Check disk usage
df -h
docker system df
```

## Troubleshooting

### Service Won't Start

```bash
# 1. Check logs
docker compose -f infra/compose/docker-compose.pilot.yml logs <service-name>

# 2. Check environment variables
docker compose -f infra/compose/docker-compose.pilot.yml config

# 3. Validate .env file
cat infra/compose/.env | grep -v "^#" | grep -v "^$"

# 4. Check for port conflicts
netstat -tuln | grep -E ":(80|443|4000|4001|5432)"

# 5. Check Docker daemon
docker info
```

### Database Connection Issues

```bash
# 1. Verify DATABASE_URL format
echo $DATABASE_URL  # Should be: postgresql://user:pass@postgres:5432/db

# 2. Test connection from API container
docker exec trident-pilot-api node -e "require('pg').Client({connectionString: process.env.DATABASE_URL}).connect().then(() => console.log('OK')).catch(e => console.error(e))"

# 3. Check postgres is accepting connections
docker exec trident-pilot-postgres pg_isready -U trident
```

### Volume Mount Issues

```bash
# 1. List volumes
docker volume ls | grep trident

# 2. Inspect volume
docker volume inspect trident_net_postgres_data
docker volume inspect trident_net_ledger_data

# 3. Check volume permissions
docker exec trident-pilot-postgres ls -la /var/lib/postgresql/data
docker exec trident-pilot-ledger ls -la /app/data
```

### Environment Variable Issues

```bash
# 1. Check variables are loaded
docker exec trident-pilot-api env | grep DATABASE_URL
docker exec trident-pilot-ledger env | grep LEDGER

# 2. Validate required variables (see env validation in startup logs)
docker compose -f infra/compose/docker-compose.pilot.yml logs api | grep -i "required\|missing\|error"
```

## Quick Reference

### Common Commands

```bash
# Start stack
./infra/scripts/pilot_up.sh

# Stop stack
./infra/scripts/pilot_down.sh

# View logs
docker compose -f infra/compose/docker-compose.pilot.yml logs -f

# Restart service
docker compose -f infra/compose/docker-compose.pilot.yml restart <service>

# Rebuild and restart
docker compose -f infra/compose/docker-compose.pilot.yml --env-file infra/compose/.env up -d --build

# Check health
curl http://localhost/health
curl http://localhost/api/health
curl http://localhost/ledger/health

# Backup
sudo ./infra/scripts/backup.sh /backups/socratic-trident/$(date +%Y%m%d)

# Restore
sudo ./infra/scripts/restore.sh /backups/socratic-trident/20260115-020000
```

### Service Names

- `trident-pilot-postgres`: PostgreSQL database
- `trident-pilot-ledger`: Ledger service
- `trident-pilot-api`: API service
- `trident-pilot-ui`: UI service
- `trident-pilot-caddy`: Caddy reverse proxy

### Volume Names

- `trident_net_postgres_data`: PostgreSQL data
- `trident_net_ledger_data`: Ledger log file
- `trident_net_caddy_data`: Caddy certificates
- `trident_net_caddy_config`: Caddy configuration cache

## Getting Help

If you encounter issues not covered in this runbook:

1. Check service logs: `docker compose -f infra/compose/docker-compose.pilot.yml logs <service>`
2. Check health endpoints: `curl http://localhost/<service>/health`
3. Review recent changes: `git log` (if using version control)
4. Consult development team with:
   - Service logs
   - Health check responses
   - Error messages
   - Steps to reproduce

## Related Documentation

- `docs/KEY_MANAGEMENT.md`: Detailed key management procedures
- `docs/TLS_PILOT_VM.md`: TLS/HTTPS configuration
- `infra/compose/.env.pilot.example`: Environment variable reference
- `apps/api/README_DOCKER.md`: API service details
- `apps/ledger/README_DOCKER.md`: Ledger service details
