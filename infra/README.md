# Infrastructure Documentation

This directory contains infrastructure configuration and deployment artifacts for Socratic Trident pilot deployments.

## Pilot VM Deployment Architecture

The pilot deployment uses a **single VM with Docker Compose** approach:

```
┌─────────────────────────────────────────────────┐
│              Pilot VM                          │
│                                                 │
│  ┌──────────────────────────────────────────┐ │
│  │  Nginx (TLS-terminating reverse proxy)   │ │
│  │  - Port 80/443                            │ │
│  │  - SSL/TLS certificates                   │ │
│  │  - Routes to services                     │ │
│  └──────────────────────────────────────────┘ │
│              │                                 │
│              ▼                                 │
│  ┌──────────────────────────────────────────┐ │
│  │  Docker Compose Network                  │ │
│  │                                           │ │
│  │  ┌──────────┐  ┌──────────┐  ┌────────┐│ │
│  │  │   API    │  │  Ledger  │  │   UI   ││ │
│  │  │  :4000   │  │  :4001   │  │  :8080 ││ │
│  │  └──────────┘  └──────────┘  └────────┘│ │
│  │       │             │                    │ │
│  │       └─────────────┴────────────────────┘ │
│  │                    │                        │
│  │              ┌──────────┐                  │
│  │              │ Postgres │                  │
│  │              │  :5432   │                  │
│  │              └──────────┘                  │
│  │              (persistent volume)            │
│  └──────────────────────────────────────────┘ │
└─────────────────────────────────────────────────┘
```

### Components

1. **Nginx Reverse Proxy**
   - Terminates TLS/SSL connections
   - Routes requests to appropriate services
   - Handles CORS headers (if needed)
   - Serves static UI assets
   - Configuration: `infra/nginx/`

2. **Docker Compose Services**
   - **API Service**: Fastify orchestrator (port 4000 internally)
   - **Ledger Service**: Transparency log service (port 4001 internally)
   - **UI Service**: Vite-built static assets served by Nginx
   - **PostgreSQL**: Database with persistent volume
   - Configuration: `infra/compose/`

3. **Persistent Storage**
   - PostgreSQL data volume (survives container restarts)
   - Ledger log file (optional, can be volume-mounted)

### Network Architecture

- **External**: Internet → Nginx (ports 80/443)
- **Internal**: Docker Compose bridge network
  - Services communicate via service names (`api`, `ledger`, `postgres`)
  - No external port exposure required (except for debugging)

### Directory Structure

```
infra/
├── README.md                    # This file
├── docker/                      # Dockerfile definitions
│   ├── api/                     # API service Dockerfile
│   ├── ledger/                  # Ledger service Dockerfile
│   └── ui/                      # UI build Dockerfile
├── compose/                     # Docker Compose configuration
│   ├── docker-compose.pilot.yml # Pilot deployment compose file
│   └── .env.pilot.example       # Environment variable template
├── nginx/                       # Nginx configuration
│   ├── nginx.conf               # Main nginx configuration
│   └── ssl/                     # SSL certificate storage (gitignored)
└── scripts/                     # Deployment and maintenance scripts
    ├── deploy.sh                # Deployment script
    ├── upgrade.sh               # Upgrade script
    └── rollback.sh              # Rollback script
```

## Deployment Approach

### Single VM Benefits

- **Simplicity**: Single machine to manage
- **Cost-effective**: No need for orchestration platform
- **Fast setup**: Docker Compose handles service coordination
- **Easy debugging**: All services accessible on one host

### Limitations

- **Single point of failure**: VM failure affects all services
- **Limited scalability**: Vertical scaling only
- **No high availability**: No automatic failover

### When to Use

- Pilot deployments
- Development/staging environments
- Small-scale production deployments
- Proof-of-concept deployments

## Environment Configuration

All environment variables are defined in `infra/compose/.env.pilot.example`.

**Key Configuration Areas:**

1. **Database**: PostgreSQL connection string (internal Docker network)
2. **CORS**: Allowed origins for API and Ledger services
3. **Authentication**: Bearer token configuration
4. **Cryptographic Keys**: Ledger Ed25519 keys (required for production)
5. **Service URLs**: Public-facing URLs for services
6. **Model Providers**: Optional LLM API keys

See `infra/compose/.env.pilot.example` for complete configuration options.

## Deployment Process

1. **VM Setup**: Provision VM, install Docker and Docker Compose
2. **DNS Configuration**: Point domain names to VM IP
3. **TLS Setup**: Obtain SSL certificates (Let's Encrypt recommended)
4. **Configuration**: Copy `.env.pilot.example` to `.env` and configure
5. **Deploy**: Run deployment script
6. **Verify**: Check health endpoints and smoke test

See `docs/DEPLOY_PILOT.md` for detailed deployment instructions.

## Maintenance

### Upgrades

1. Pull latest code
2. Update `.env` if needed
3. Run upgrade script: `infra/scripts/upgrade.sh`
4. Verify services are healthy

### Rollbacks

1. Identify previous working version/tag
2. Run rollback script: `infra/scripts/rollback.sh`
3. Verify services are healthy

### Monitoring

- Health endpoints: `/health` on API and Ledger
- Metrics endpoint: `/metrics` on API
- Logs: `docker-compose logs -f [service]`

## Security Considerations

1. **TLS/SSL**: Always use HTTPS in production
2. **Authentication**: Enable `AUTH_ENABLED=true` for pilot deployments
3. **Secrets**: Never commit `.env` file with real secrets
4. **Keys**: Store Ed25519 keys securely (key management service recommended)
5. **Firewall**: Restrict access to VM (SSH, HTTP/HTTPS only)
6. **Updates**: Keep Docker, OS, and application dependencies updated

## Next Steps

- Production deployment guide: `docs/DEPLOY_PILOT.md`
- Docker Compose configuration: `infra/compose/docker-compose.pilot.yml`
- Nginx configuration: `infra/nginx/nginx.conf`
- Environment variables: `infra/compose/.env.pilot.example`
