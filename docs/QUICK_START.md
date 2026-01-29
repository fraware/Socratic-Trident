# Quick Start Guide - Complete Setup

Complete commands to get Socratic Trident running from scratch.

## Prerequisites Check

```bash
# Verify Docker is running
docker ps

# Verify PostgreSQL container exists
docker ps --filter "name=postgres"
```

## Step 1: Start PostgreSQL Database

```bash
# Start PostgreSQL (uses port 5433 to avoid conflict with local PostgreSQL)
docker-compose up postgres -d

# Wait a few seconds for it to be ready
sleep 5

# Verify it's running
docker-compose ps postgres
```

## Step 2: Run Database Migrations

```bash
# Run migrations using Docker (bypasses Windows networking issues)
bash scripts/migrate-docker.sh
```

**Expected output:** `✓ Migrations completed successfully!`

## Step 3: Start the API Server

**Open a NEW terminal (Terminal 1):**

```bash
# Navigate to project directory
cd "~/OneDrive/Documents/Documents Matéo/AFTER STANFORD/Cosmos Grant/Socratic-Trident"

# Set DATABASE_URL (REQUIRED - use port 5433)
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident?connect_timeout=10"

# Optional: Enable LLM mode (see docs/ENABLE_LLM_MODE.md for details)
# export USE_DEBATE_ENGINE="true"
# export USE_REAL_MODELS="true"
# export OPENAI_API_KEY="sk-your-key-here"

# Verify DATABASE_URL is set
echo $DATABASE_URL

# Start the API server
pnpm --filter @trident/api dev
```

**Expected output:**
```
Configuration:
  NODE_ENV: development
  API Base URL: http://localhost:4000
  Ledger Base URL: http://localhost:4001
  Allowed Origins: ...
Connecting to database...
DATABASE_URL: postgresql://trident:****@127.0.0.1:5433/trident?connect_timeout=10
Database connected successfully
API listening on http://localhost:4000
```

**Keep this terminal open!**

## Step 4: (Optional) Start the Ledger Service

**Open a NEW terminal (Terminal 2):**

```bash
# Navigate to project directory
cd "~/OneDrive/Documents/Documents Matéo/AFTER STANFORD/Cosmos Grant/Socratic-Trident"

# Start the Ledger service
pnpm --filter @trident/ledger dev
```

**Expected output:** `Ledger listening on http://localhost:4001`

**Keep this terminal open!**

## Step 5: Start the UI

**Open a NEW terminal (Terminal 3):**

```bash
# Navigate to project directory
cd "~/OneDrive/Documents/Documents Matéo/AFTER STANFORD/Cosmos Grant/Socratic-Trident"

# Start the UI
pnpm --filter @trident/ui dev
```

**Expected output:** 
```
  VITE v5.x.x  ready in xxx ms

  ➜  Local:   http://localhost:8080/
  ➜  Network: use --host to expose
```

**Note:** If port 8080 is taken, Vite will automatically use the next available port (8081, 8082, etc.)

## Step 6: Verify Everything is Working

**In a new terminal, test the API:**

```bash
# Test API health endpoint
curl http://localhost:4000/health

# Expected: {"status":"ok","timestamp":"..."}
```

**Test the UI:**
1. Open your browser to `http://localhost:8080` (or the port shown in Terminal 3)
2. Try creating a session
3. Should work without "NETWORK_ERROR"

## Troubleshooting

### API Server Won't Start

**Problem:** API hangs after "Configuration:" message

**Solution:**
```bash
# Make sure DATABASE_URL is set correctly
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident?connect_timeout=10"

# Verify PostgreSQL is running on port 5433
docker-compose ps postgres

# Test database connection
PGPASSWORD=trident_dev psql -h 127.0.0.1 -p 5433 -U trident -d trident -c "SELECT 1;"
```

### Port Conflicts

**Problem:** Port 4000, 4001, or 8080 already in use

**Solution:**
```bash
# Check what's using the port
netstat -ano | findstr :4000

# Change API port (if needed)
PORT=4001 pnpm --filter @trident/api dev

# Change UI port (if needed)
PORT=8081 pnpm --filter @trident/ui dev
```

### Database Connection Issues

**Problem:** "password authentication failed" or connection timeout

**Solution:**
```bash
# Restart PostgreSQL container
docker-compose restart postgres

# Wait for it to be ready
sleep 5

# Test connection
PGPASSWORD=trident_dev psql -h 127.0.0.1 -p 5433 -U trident -d trident -c "SELECT 1;"
```

## Quick Reference

### All Services Running

- **PostgreSQL**: `docker-compose ps postgres` (should show "Running")
- **API**: `curl http://localhost:4000/health` (should return JSON)
- **Ledger**: `curl http://localhost:4001/health` (should return JSON)
- **UI**: Open `http://localhost:8080` (or shown port) in browser

### Stop All Services

```bash
# Stop API, Ledger, UI: Press Ctrl+C in each terminal

# Stop PostgreSQL
docker-compose down postgres
```

### Restart Everything

```bash
# 1. Stop all services (Ctrl+C in terminals)

# 2. Restart PostgreSQL
docker-compose restart postgres
sleep 5

# 3. Restart API (Terminal 1)
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident?connect_timeout=10"
pnpm --filter @trident/api dev

# 4. Restart Ledger (Terminal 2, optional)
pnpm --filter @trident/ledger dev

# 5. Restart UI (Terminal 3)
pnpm --filter @trident/ui dev
```

## Environment Variables Reference

### API Server (Terminal 1)
```bash
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident?connect_timeout=10"
```

### UI (Terminal 3)
No environment variables needed - uses `config.json` or defaults.

### Ledger (Terminal 2)
No environment variables needed for development.

## Notes

- **Windows Users**: Always use `127.0.0.1` instead of `localhost` for DATABASE_URL
- **Port 5433**: Changed from 5432 to avoid conflict with local PostgreSQL
- **DATABASE_URL**: Must be set in the same terminal where you run the API server
- **Multiple Terminals**: Each service needs its own terminal window
