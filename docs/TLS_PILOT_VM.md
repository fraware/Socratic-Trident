# TLS Configuration for Pilot VM Deployment

This guide describes how to configure TLS/HTTPS for the Socratic Trident pilot deployment on a single VM using Docker Compose.

## Overview

The pilot deployment uses **Caddy** as the default reverse proxy with automatic TLS via Let's Encrypt. Caddy automatically:
- Obtains Let's Encrypt certificates
- Renews certificates before expiry (no manual intervention)
- Handles HTTP → HTTPS redirects
- Provides OCSP stapling

**Alternative**: Nginx + Certbot (manual certificate management) is documented as Option B.

## Prerequisites

### DNS Configuration

Before enabling TLS, ensure your domain DNS is configured:

1. **A Record**: Point your domain to the VM's public IP
   ```
   yourdomain.com    A    <VM_PUBLIC_IP>
   ```

2. **Optional - WWW subdomain**:
   ```
   www.yourdomain.com    A    <VM_PUBLIC_IP>
   ```

3. **Verify DNS propagation**:
   ```bash
   dig yourdomain.com
   # or
   nslookup yourdomain.com
   ```

4. **Firewall**: Ensure ports 80 and 443 are open
   ```bash
   # Ubuntu/Debian
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   
   # Or for cloud providers, configure security groups/firewall rules
   ```

### VM Requirements

- Public IP address
- Domain name pointing to the VM
- Ports 80 and 443 accessible from the internet
- Docker and Docker Compose installed

## Option A: Caddy with Automatic TLS (Recommended)

Caddy is the default and recommended option. It handles TLS automatically with zero configuration after initial setup.

### Advantages

- **Automatic certificate management**: No manual renewal
- **Zero-downtime renewals**: Certificates renew in background
- **Simple configuration**: Single Caddyfile
- **Built-in security**: Modern TLS defaults, OCSP stapling

### Setup Steps

1. **Update Caddyfile** (`infra/caddy/Caddyfile`):
   
   Uncomment and configure the HTTPS server block:
   ```caddyfile
   yourdomain.com {
       # ... rest of configuration
   }
   ```
   
   Set your email for Let's Encrypt (in global options):
   ```caddyfile
   {
       email your-email@example.com
   }
   ```

2. **Update environment variables** (`infra/compose/.env`):
   ```bash
   # Set to your domain (HTTPS)
   ALLOWED_ORIGINS=https://yourdomain.com
   TRIDENT_API_BASE_URL=https://yourdomain.com
   TRIDENT_LEDGER_BASE_URL=https://yourdomain.com
   
   # UI runtime config
   VITE_TRIDENT_API_BASE_URL=https://yourdomain.com/v1
   VITE_TRIDENT_LEDGER_BASE_URL=https://yourdomain.com/ledger/v1
   ```

3. **Start the stack**:
   ```bash
   ./infra/scripts/pilot_up.sh
   ```

4. **Verify TLS**:
   ```bash
   # Check certificate
   curl -vI https://yourdomain.com/health
   
   # Check certificate details
   openssl s_client -connect yourdomain.com:443 -servername yourdomain.com
   ```

### Certificate Storage

Caddy stores certificates in a Docker volume (`caddy_data`). Certificates persist across container restarts.

**Location in container**: `/data/caddy/certificates/`

**Backup certificates** (optional):
```bash
docker cp trident-pilot-caddy:/data/caddy/certificates ./caddy-certificates-backup
```

### Certificate Renewal

Caddy automatically renews certificates:
- **Renewal window**: 30 days before expiry
- **Process**: Background renewal, zero downtime
- **Verification**: Check logs for renewal events

**Monitor renewal**:
```bash
docker logs trident-pilot-caddy | grep -i "renew\|certificate"
```

### Troubleshooting

**Certificate not obtained**:
- Verify DNS points to VM: `dig yourdomain.com`
- Check port 80 is accessible: `curl http://yourdomain.com/health`
- Review Caddy logs: `docker logs trident-pilot-caddy`
- Verify email is set in Caddyfile

**Certificate renewal fails**:
- Check DNS still points to VM
- Verify ports 80/443 are accessible
- Review Let's Encrypt rate limits (5 certs per domain per week)
- Check Caddy logs for specific errors

**HTTP → HTTPS redirect not working**:
- Verify HTTPS server block is uncommented in Caddyfile
- Check Caddyfile syntax: `docker exec trident-pilot-caddy caddy validate --config /etc/caddy/Caddyfile`

## Option B: Nginx + Certbot (Manual)

This option requires manual certificate management but provides more control.

### Advantages

- **Full control**: Manual certificate management
- **Familiar tooling**: Standard nginx + certbot
- **Custom configuration**: More nginx-specific options

### Disadvantages

- **Manual renewal**: Requires cron job or manual intervention
- **More complex**: Multiple tools to manage
- **Potential downtime**: If renewal fails

### Setup Steps

1. **Update nginx configuration** (`infra/nginx/conf.d/pilot.conf`):
   
   Uncomment the HTTPS server block and configure:
   ```nginx
   server {
       listen 443 ssl http2;
       server_name yourdomain.com;
       
       ssl_certificate /etc/nginx/ssl/fullchain.pem;
       ssl_certificate_key /etc/nginx/ssl/privkey.pem;
       # ... rest of configuration
   }
   ```

2. **Obtain certificate with Certbot**:
   ```bash
   # Install certbot (on host, not in container)
   sudo apt-get update
   sudo apt-get install certbot
   
   # Obtain certificate (standalone mode)
   sudo certbot certonly --standalone -d yourdomain.com
   
   # Certificates are stored in:
   # /etc/letsencrypt/live/yourdomain.com/
   ```

3. **Mount certificates in docker-compose**:
   
   Update `infra/compose/docker-compose.pilot.yml`:
   ```yaml
   nginx:
     volumes:
       - ../nginx/nginx.conf:/etc/nginx/nginx.conf:ro
       - ../nginx/conf.d:/etc/nginx/conf.d:ro
       - /etc/letsencrypt/live/yourdomain.com/fullchain.pem:/etc/nginx/ssl/fullchain.pem:ro
       - /etc/letsencrypt/live/yourdomain.com/privkey.pem:/etc/nginx/ssl/privkey.pem:ro
   ```

4. **Set up automatic renewal**:
   
   Create renewal script (`/usr/local/bin/renew-tls.sh`):
   ```bash
   #!/bin/bash
   certbot renew --quiet --deploy-hook "docker compose -f /path/to/infra/compose/docker-compose.pilot.yml restart nginx"
   ```
   
   Add to crontab (runs twice daily):
   ```bash
   sudo crontab -e
   # Add:
   0 0,12 * * * /usr/local/bin/renew-tls.sh
   ```

5. **Start the stack**:
   ```bash
   ./infra/scripts/pilot_up.sh
   ```

### Certificate Renewal (Nginx + Certbot)

Certificates must be renewed manually or via cron:

**Manual renewal**:
```bash
sudo certbot renew
docker compose -f infra/compose/docker-compose.pilot.yml restart nginx
```

**Automatic renewal** (via cron):
- Certbot checks for renewal twice daily
- Use `--deploy-hook` to restart nginx after renewal
- Monitor renewal logs: `/var/log/letsencrypt/letsencrypt.log`

## Service Restart and Zero-Downtime

### Caddy (Automatic TLS)

Caddy handles renewals in the background with zero downtime. No manual restart needed.

**Manual restart** (if needed):
```bash
docker compose -f infra/compose/docker-compose.pilot.yml restart caddy
```

### Nginx + Certbot

After certificate renewal, restart nginx:

```bash
# Restart nginx only (other services continue running)
docker compose -f infra/compose/docker-compose.pilot.yml restart nginx

# Or reload nginx configuration (zero downtime)
docker exec trident-pilot-nginx nginx -s reload
```

**Zero-downtime renewal script**:
```bash
#!/bin/bash
# Renew certificates
certbot renew --quiet

# Reload nginx (zero downtime)
docker exec trident-pilot-nginx nginx -s reload
```

## Security Best Practices

1. **Use strong TLS configuration**:
   - TLS 1.2+ only
   - Modern cipher suites
   - OCSP stapling (Caddy does this automatically)

2. **Security headers** (already configured):
   - `Strict-Transport-Security`
   - `X-Frame-Options`
   - `X-Content-Type-Options`

3. **Certificate monitoring**:
   - Monitor certificate expiry (Caddy: automatic, Certbot: check logs)
   - Set up alerts for renewal failures

4. **Firewall**:
   - Only expose ports 80 and 443
   - Block direct access to service ports (4000, 4001)

## Testing TLS Configuration

### Verify Certificate

```bash
# Check certificate details
openssl s_client -connect yourdomain.com:443 -servername yourdomain.com

# Check certificate expiry
echo | openssl s_client -connect yourdomain.com:443 -servername yourdomain.com 2>/dev/null | openssl x509 -noout -dates
```

### Test TLS Grade

Use online tools:
- [SSL Labs SSL Test](https://www.ssllabs.com/ssltest/)
- [Security Headers](https://securityheaders.com/)

### Verify Headers

```bash
# Check security headers
curl -I https://yourdomain.com/

# Check HSTS header
curl -I https://yourdomain.com/ | grep -i strict-transport
```

## Troubleshooting

### Common Issues

**"Certificate not found" (Caddy)**:
- Check DNS resolution
- Verify port 80 is accessible
- Review Caddy logs: `docker logs trident-pilot-caddy`

**"Connection refused" (Nginx)**:
- Verify certificates are mounted correctly
- Check nginx configuration: `docker exec trident-pilot-nginx nginx -t`
- Review nginx logs: `docker logs trident-pilot-nginx`

**"Certificate expired"**:
- Caddy: Check logs for renewal errors
- Certbot: Run `sudo certbot renew` manually

**"Mixed content" errors in browser**:
- Ensure all URLs use HTTPS (check UI config, API base URLs)
- Verify `X-Forwarded-Proto` header is set correctly

### Getting Help

- Caddy documentation: https://caddyserver.com/docs/
- Certbot documentation: https://certbot.eff.org/docs/
- Let's Encrypt community: https://community.letsencrypt.org/

## Migration from HTTP to HTTPS

If you're migrating an existing HTTP deployment:

1. **Update environment variables** to use HTTPS URLs
2. **Update Caddyfile** or nginx config with your domain
3. **Restart services**: `./infra/scripts/pilot_up.sh`
4. **Verify**: Check that HTTP redirects to HTTPS
5. **Update bookmarks/links**: Update any hardcoded HTTP URLs

## Localhost/Development

For local development without TLS:

- Use the HTTP server block in Caddyfile (already configured)
- Set `ALLOWED_ORIGINS=http://localhost`
- No DNS or certificate setup needed
