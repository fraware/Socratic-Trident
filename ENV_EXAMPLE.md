# Environment Variables Configuration

Copy the contents below to create `.env` files in the appropriate directories.

## Root `.env` (for docker-compose and local development)

```bash
# =============================================================================
# Environment
# =============================================================================
NODE_ENV=development

# =============================================================================
# Database
# =============================================================================
# PostgreSQL connection URL
# For local development with docker-compose:
DATABASE_URL=postgresql://trident:trident_dev@localhost:5432/trident

# For production, use your actual database URL:
# DATABASE_URL=postgresql://user:password@host:5432/database

# =============================================================================
# API Configuration
# =============================================================================
# API server port (default: 4000)
PORT=4000

# API base URL (used by web app and other clients)
# For local development:
TRIDENT_API_BASE_URL=http://localhost:4000

# For production:
# TRIDENT_API_BASE_URL=https://api.yourdomain.com

# CORS allowed origins (comma-separated)
# In development, localhost origins (3000, 5173) are automatically allowed
# In production, this is REQUIRED
# For Vite UI: include your frontend URL
ALLOWED_ORIGINS=http://localhost:5173,https://app.yourdomain.com

# =============================================================================
# Ledger Configuration
# =============================================================================
# Ledger service port (default: 4001)
LEDGER_PORT=4001

# Ledger base URL (used by API and web app)
# For local development:
TRIDENT_LEDGER_BASE_URL=http://localhost:4001

# For production:
# TRIDENT_LEDGER_BASE_URL=https://ledger.yourdomain.com

# Ledger publisher keys (for production)
# Generate Ed25519 keypair for ledger signing
LEDGER_PUBLISHER_ID=your-publisher-id
LEDGER_PUBLISHER_PRIVATE_KEY=your-ed25519-private-key-base64

# =============================================================================
# Model Provider Keys (Optional)
# =============================================================================
# OpenAI API key (for GPT models)
# Dev keys (starting with "dev_") are only allowed in development/test
OPENAI_API_KEY=your-openai-api-key

# Anthropic API key (for Claude models)
# Dev keys (starting with "dev_") are only allowed in development/test
ANTHROPIC_API_KEY=your-anthropic-api-key

# Model provider selection
MODEL_PROVIDER=stub
MODEL_NAME=stub-model

# Enable real models (requires API keys)
USE_REAL_MODELS=false

# Enable debate engine (vs fixture mode)
USE_DEBATE_ENGINE=false

# =============================================================================
# Evidence Retrieval (Optional)
# =============================================================================
# Tavily Search API key (for evidence retrieval)
# Dev keys (starting with "dev_") are only allowed in development/test
TAVILY_API_KEY=your-tavily-api-key

# =============================================================================
# Pilot Safety Features
# =============================================================================
# Rate limiting (enabled by default)
# Set to "false" to disable rate limiting
RATE_LIMIT_ENABLED=true
# Maximum requests per window
RATE_LIMIT_MAX_REQUESTS=100
# Rate limit window in milliseconds (default: 60000 = 1 minute)
RATE_LIMIT_WINDOW_MS=60000

# Pilot authentication (disabled by default, enable for production)
# Set to "true" to enable Bearer token authentication
AUTH_ENABLED=false
# Comma-separated list of valid Bearer tokens
# Example: AUTH_TOKENS=token1,token2,token3
AUTH_TOKENS=
```

## `apps/web/.env.local` (for Next.js web app)

```bash
# Next.js requires NEXT_PUBLIC_ prefix for client-side variables

# API base URL (used by web app)
NEXT_PUBLIC_TRIDENT_API_BASE_URL=http://localhost:4000

# Ledger base URL (used by web app)
NEXT_PUBLIC_TRIDENT_LEDGER_BASE_URL=http://localhost:4001

# For production:
# NEXT_PUBLIC_TRIDENT_API_BASE_URL=https://api.yourdomain.com
# NEXT_PUBLIC_TRIDENT_LEDGER_BASE_URL=https://ledger.yourdomain.com
```

## Environment Variable Validation

- **Dev keys**: Keys starting with `dev_` are only allowed when `NODE_ENV=development` or `NODE_ENV=test`
- **Production**: `ALLOWED_ORIGINS` is required in production
- **CORS**: In development, localhost origins are automatically allowed

## Usage Examples

### Local Development

```bash
# Root .env
NODE_ENV=development
DATABASE_URL=postgresql://trident:trident_dev@localhost:5432/trident
TRIDENT_API_BASE_URL=http://localhost:4000
TRIDENT_LEDGER_BASE_URL=http://localhost:4001

# apps/web/.env.local
NEXT_PUBLIC_TRIDENT_API_BASE_URL=http://localhost:4000
NEXT_PUBLIC_TRIDENT_LEDGER_BASE_URL=http://localhost:4001
```

### Production

```bash
# Root .env
NODE_ENV=production
DATABASE_URL=postgresql://user:password@db.example.com:5432/trident
TRIDENT_API_BASE_URL=https://api.example.com
TRIDENT_LEDGER_BASE_URL=https://ledger.example.com
ALLOWED_ORIGINS=https://app.example.com,https://www.example.com

# apps/web/.env.local
NEXT_PUBLIC_TRIDENT_API_BASE_URL=https://api.example.com
NEXT_PUBLIC_TRIDENT_LEDGER_BASE_URL=https://ledger.example.com
```
