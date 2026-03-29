# Pilot Deployment Guide

## Purpose

Provide an operator-grade, reproducible pilot deployment procedure (single VM + Docker Compose + reverse proxy) with safe defaults and explicit verification gates.

## Audience

Operators deploying a pilot environment and engineers validating a deployed stack.

## Last reviewed

2026-03-29

## Related

- `docs/RUNBOOK.md` (operational workflows, release checklist, smoke/stage validation)
- `docs/STAGE_SMOKE.md` (deployed stack validation procedure)
- `docs/SECURITY.md` (security hardening guidance)
- `DATABASE_SETUP.md` (DB topology and ports; local vs pilot)

This guide covers deploying Socratic Trident to a single VM using Docker Compose with an Nginx reverse proxy.

## Architecture Overview

The pilot deployment uses:

- **Single VM**: All services run on one machine
- **Docker Compose**: Orchestrates API, Ledger, UI, and PostgreSQL services
- **Nginx**: TLS-terminating reverse proxy
- **Persistent PostgreSQL volume**: Database data survives container restarts

See [docs/RUNBOOK.md](RUNBOOK.md) and [DATABASE_SETUP.md](../DATABASE_SETUP.md) for architecture and operational details.

## Prerequisites

### VM Requirements

- **OS**: Ubuntu 22.04 LTS or similar Linux distribution
- **CPU**: 2+ cores recommended
- **RAM**: 4GB+ recommended (8GB+ for production workloads)
- **Disk**: 20GB+ free space
- **Network**: Public IP address with ports 80 and 443 open

### Software Requirements

- Docker 24.0+ installed
- Docker Compose v2.0+ installed
- Nginx installed
- Domain names configured (or use IP address for testing)

### Domain Configuration

You'll need:

- **API domain**: e.g., `api.yourdomain.com`
- **Ledger domain**: e.g., `ledger.yourdomain.com`
- **UI domain**: e.g., `app.yourdomain.com` (or serve from API domain)

## VM Setup

### 1. Initial VM Configuration

```bash
# Update system packages
sudo apt update && sudo apt upgrade -y

# Install required packages
sudo apt install -y curl git nginx certbot python3-certbot-nginx

# Install Docker
curl -fsSL https://get.docker.com -o get-docker.sh
sudo sh get-docker.sh

# Install Docker Compose plugin
sudo apt install -y docker-compose-plugin

# Add user to docker group (logout/login required)
sudo usermod -aG docker $USER

# Verify installations
docker --version
docker compose version
nginx -v
```

### 2. Firewall Configuration

```bash
# Allow SSH, HTTP, and HTTPS
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

### 3. Clone Repository

```bash
# Clone repository
git clone <repository-url>
cd Socratic-Trident

# Checkout release tag (if deploying specific version)
git checkout v0.1.0-rc.1
```

## DNS Configuration

### Option 1: Domain Names (Recommended)

1. **Create DNS A records** pointing to your VM's public IP:
   - `api.yourdomain.com` → VM IP
   - `ledger.yourdomain.com` → VM IP
   - `app.yourdomain.com` → VM IP (or use same as API)

2. **Verify DNS propagation**:
   ```bash
   dig api.yourdomain.com
   dig ledger.yourdomain.com
   ```

### Option 2: IP Address (Testing Only)

For testing without domains, you can use the VM's IP address directly. Update Nginx configuration and environment variables accordingly.

**Note**: TLS certificates require domain names. IP-only deployments cannot use Let's Encrypt.

## TLS/SSL Setup

### Using Let's Encrypt (Recommended)

```bash
# Obtain certificates for all domains
sudo certbot --nginx -d api.yourdomain.com -d ledger.yourdomain.com -d app.yourdomain.com

# Certificates are automatically renewed via certbot timer
# Verify renewal: sudo certbot renew --dry-run
```

### Manual Certificate Installation

If using your own certificates:

1. Place certificates in `/etc/nginx/ssl/`:

   ```bash
   sudo mkdir -p /etc/nginx/ssl
   sudo cp your-cert.crt /etc/nginx/ssl/
   sudo cp your-cert.key /etc/nginx/ssl/
   sudo chmod 600 /etc/nginx/ssl/*.key
   ```

2. Update Nginx configuration to reference certificate paths.

## Configuration

### 1. Environment Variables

```bash
# Copy example environment file
cp infra/compose/.env.pilot.example infra/compose/.env

# Edit configuration
nano infra/compose/.env
```

**Required Configuration:**

- `DATABASE_URL`: PostgreSQL connection string (internal Docker network)
- `ALLOWED_ORIGINS`: Comma-separated list of frontend origins
- `AUTH_ENABLED=true`: Enable authentication
- `AUTH_TOKENS`: Comma-separated list of valid tokens
- `LEDGER_PUBKEY_ED25519`: Ledger public key (base64url)
- `LEDGER_SECRETKEY_ED25519`: Ledger secret key (base64url)
- `TRIDENT_API_BASE_URL`: Public API URL (HTTPS)
- `TRIDENT_LEDGER_BASE_URL`: Public Ledger URL (HTTPS)

**Generate Ed25519 Keys:**

```bash
# Generate ledger keys
pnpm --filter @trident/canonical generate-keypair
# Copy the public and secret keys to .env
```

See [infra/compose/.env.pilot.example](../infra/compose/.env.pilot.example) for complete configuration options.

### 2. Nginx Configuration

```bash
# Copy Nginx configuration template
sudo cp infra/nginx/nginx.conf /etc/nginx/sites-available/socratic-trident

# Edit configuration with your domains
sudo nano /etc/nginx/sites-available/socratic-trident

# Enable site
sudo ln -s /etc/nginx/sites-available/socratic-trident /etc/nginx/sites-enabled/

# Test configuration
sudo nginx -t

# Reload Nginx
sudo systemctl reload nginx
```

## Deployment

### 1. Build and Start Services

```bash
# Navigate to compose directory
cd infra/compose

# Build and start all services
docker compose -f docker-compose.pilot.yml up -d --build

# Check service status
docker compose -f docker-compose.pilot.yml ps

# View logs
docker compose -f docker-compose.pilot.yml logs -f
```

### 2. Run Database Migrations

```bash
# Migrations should run automatically on API startup
# Verify by checking API logs:
docker compose -f docker-compose.pilot.yml logs api | grep -i migration
```

### 3. Verify Deployment

```bash
# Check API health
curl https://api.yourdomain.com/health

# Check Ledger health
curl https://ledger.yourdomain.com/health

# Check UI (should return HTML)
curl https://app.yourdomain.com
```

### 4. Smoke Test

```bash
# Run smoke test from deployment machine
# (Requires API and Ledger to be accessible)
pnpm smoke-e2e
```

## Upgrade Procedure

### 1. Prepare Upgrade

```bash
# Pull latest code
git pull origin main

# Checkout target version/tag
git checkout v0.1.0-rc.2  # Example

# Review changes
git log HEAD..v0.1.0-rc.2
```

### 2. Update Configuration

```bash
# Review .env for any new required variables
# Compare with .env.pilot.example
diff infra/compose/.env infra/compose/.env.pilot.example
```

### 3. Perform Upgrade

```bash
cd infra/compose

# Stop services
docker compose -f docker-compose.pilot.yml down

# Pull latest images (if using pre-built images)
# OR rebuild from source:
docker compose -f docker-compose.pilot.yml build

# Start services
docker compose -f docker-compose.pilot.yml up -d

# Verify services are healthy
docker compose -f docker-compose.pilot.yml ps
curl https://api.yourdomain.com/health
```

### 4. Verify Upgrade

```bash
# Check service versions
curl -H "Accept: application/json" https://api.yourdomain.com/health | jq

# Run smoke test
pnpm smoke-e2e
```

## Rollback Procedure

### 1. Identify Previous Version

```bash
# List recent tags/commits
git tag -l
git log --oneline -10
```

### 2. Rollback Code

```bash
# Checkout previous version
git checkout v0.1.0-rc.1  # Example previous version

# Rebuild and restart
cd infra/compose
docker compose -f docker-compose.pilot.yml down
docker compose -f docker-compose.pilot.yml build
docker compose -f docker-compose.pilot.yml up -d
```

### 3. Database Rollback

**Warning**: Database rollback depends on migration reversibility.

```bash
# If migrations are reversible, Prisma can rollback
# Otherwise, restore from backup

# Option 1: Restore from backup (recommended)
# Restore PostgreSQL volume from backup

# Option 2: Manual rollback (if migrations support it)
# Review migration files and create reverse migrations
```

### 4. Verify Rollback

```bash
# Check services are healthy
docker compose -f docker-compose.pilot.yml ps
curl https://api.yourdomain.com/health

# Run smoke test
pnpm smoke-e2e
```

## Monitoring and Maintenance

### Health Checks

```bash
# API health
curl https://api.yourdomain.com/health

# Ledger health
curl https://ledger.yourdomain.com/health

# Metrics (if enabled)
curl https://api.yourdomain.com/metrics
```

### Logs

```bash
# All services
docker compose -f docker-compose.pilot.yml logs -f

# Specific service
docker compose -f docker-compose.pilot.yml logs -f api
docker compose -f docker-compose.pilot.yml logs -f ledger

# Last 100 lines
docker compose -f docker-compose.pilot.yml logs --tail=100 api
```

### Database Maintenance

```bash
# Connect to database
docker compose -f docker-compose.pilot.yml exec postgres psql -U trident -d trident

# Backup database
docker compose -f docker-compose.pilot.yml exec postgres pg_dump -U trident trident > backup.sql

# Restore database
docker compose -f docker-compose.pilot.yml exec -T postgres psql -U trident trident < backup.sql
```

### Service Restarts

```bash
# Restart specific service
docker compose -f docker-compose.pilot.yml restart api

# Restart all services
docker compose -f docker-compose.pilot.yml restart
```

## Troubleshooting

### Services Not Starting

```bash
# Check service status
docker compose -f docker-compose.pilot.yml ps

# Check logs for errors
docker compose -f docker-compose.pilot.yml logs api
docker compose -f docker-compose.pilot.yml logs ledger

# Verify environment variables
docker compose -f docker-compose.pilot.yml config
```

### Database Connection Issues

```bash
# Verify PostgreSQL is running
docker compose -f docker-compose.pilot.yml ps postgres

# Check database connection
docker compose -f docker-compose.pilot.yml exec api env | grep DATABASE_URL

# Test connection
docker compose -f docker-compose.pilot.yml exec postgres psql -U trident -d trident -c "SELECT 1;"
```

### Nginx Issues

```bash
# Test Nginx configuration
sudo nginx -t

# Check Nginx error logs
sudo tail -f /var/log/nginx/error.log

# Check Nginx access logs
sudo tail -f /var/log/nginx/access.log

# Reload Nginx
sudo systemctl reload nginx
```

### TLS Certificate Issues

```bash
# Check certificate expiration
sudo certbot certificates

# Renew certificates manually
sudo certbot renew

# Verify certificate installation
openssl s_client -connect api.yourdomain.com:443 -servername api.yourdomain.com
```

## Security Checklist

- [ ] TLS/SSL certificates installed and valid
- [ ] `AUTH_ENABLED=true` in production
- [ ] `AUTH_TOKENS` configured with strong tokens
- [ ] `ALLOWED_ORIGINS` restricted to frontend domain(s)
- [ ] Ed25519 keys generated securely and stored safely
- [ ] `.env` file not committed to version control
- [ ] Firewall configured (only SSH, HTTP, HTTPS open)
- [ ] Database password is strong
- [ ] Regular security updates applied
- [ ] Logs monitored for suspicious activity

## Next Steps

- **Production Hardening**: Review [docs/SECURITY.md](SECURITY.md)
- **Monitoring Setup**: Configure Prometheus/Grafana (future)
- **Backup Strategy**: Set up automated database backups
- **Scaling**: Consider multi-VM deployment for high availability

## Additional Resources

- Infrastructure overview: `infra/compose/docker-compose.pilot.yml` and `infra/nginx/nginx.conf`
- Environment variables: [infra/compose/.env.pilot.example](../infra/compose/.env.pilot.example)
- Operational runbook: [docs/RUNBOOK.md](RUNBOOK.md)
- Security documentation: [docs/SECURITY.md](SECURITY.md)
