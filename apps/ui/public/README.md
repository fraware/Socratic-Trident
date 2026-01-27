# Public Assets

This directory contains static assets that are copied to `dist/` during build.

## Files

- `config.json.example`: Template for runtime configuration
- `config.json`: Development default configuration (gitignored in dist/)

## Runtime Configuration

The UI loads configuration from `/config.json` at runtime. This allows the same build artifact to be deployed to multiple environments.

### Development

For local development, `config.json` in this directory provides defaults. These are used when running `pnpm dev`.

### Production

For production deployments:

1. Copy `config.json.example` to `config.json` in the `dist/` directory after build
2. Customize `config.json` with environment-specific values
3. Deploy the `dist/` directory

**Important**: Never commit `config.json` with real tokens or production URLs to version control.

See `docs/DEPLOY_UI.md` for complete deployment instructions.
