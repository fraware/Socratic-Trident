# Environment Variables Quick Reference

## Required for API

- `DATABASE_URL` - PostgreSQL connection string
- `TRIDENT_API_BASE_URL` - API base URL (default: http://localhost:4000)
- `TRIDENT_LEDGER_BASE_URL` - Ledger base URL (default: http://localhost:4001)
- `ALLOWED_ORIGINS` - CORS allowed origins (required in production, auto-allows localhost:3000 and localhost:5173 in dev)

## Required for Web App

- `NEXT_PUBLIC_TRIDENT_API_BASE_URL` - API base URL for client-side (default: http://localhost:4000)
- `NEXT_PUBLIC_TRIDENT_LEDGER_BASE_URL` - Ledger base URL for client-side (default: http://localhost:4001)

## Optional

- `OPENAI_API_KEY` - OpenAI API key (dev keys only in dev/test)
- `ANTHROPIC_API_KEY` - Anthropic API key (dev keys only in dev/test)
- `TAVILY_API_KEY` - Tavily Search API key (dev keys only in dev/test)
- `MODEL_PROVIDER` - Model provider (default: stub)
- `USE_REAL_MODELS` - Enable real models (default: false)
- `USE_DEBATE_ENGINE` - Enable debate engine (default: false)

## Pilot Safety Features

- `RATE_LIMIT_ENABLED` - Enable rate limiting (default: true)
- `RATE_LIMIT_MAX_REQUESTS` - Max requests per window (default: 100)
- `RATE_LIMIT_WINDOW_MS` - Rate limit window in ms (default: 60000)
- `AUTH_ENABLED` - Enable Bearer token auth (default: false)
- `AUTH_TOKENS` - Comma-separated list of valid tokens

See `ENV_EXAMPLE.md` for complete configuration examples.
