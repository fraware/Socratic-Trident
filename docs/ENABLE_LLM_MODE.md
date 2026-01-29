# Enabling LLM-Based Answers

This guide explains how to switch from fixture/hardcoded answers to real LLM-based responses.

## Overview

The system has two feature flags that control behavior:

1. **`USE_DEBATE_ENGINE`**: Enables the debate engine pipeline (instead of loading fixtures)
2. **`USE_REAL_MODELS`**: Enables real LLM providers (instead of stub mode)

## Current Mode (Default)

By default, the system runs in **fixture mode**:
- `USE_DEBATE_ENGINE=false` → Loads hardcoded debate output from conformance vectors
- `USE_REAL_MODELS=false` → Uses stub providers (no API calls, no costs)

## Enabling LLM Mode

### Step 1: Get API Keys

You need API keys from at least one provider:

**OpenAI:**
- Get your API key from: https://platform.openai.com/api-keys
- Format: `sk-...` (starts with `sk-`)

**Anthropic (Claude):**
- Get your API key from: https://console.anthropic.com/settings/keys
- Format: `sk-ant-...` (starts with `sk-ant-`)

### Step 2: Set Environment Variables

**For PowerShell (Windows):**

```powershell
# Set database URL (required)
$env:DATABASE_URL = "postgresql://trident:trident_dev@127.0.0.1:5433/trident?connect_timeout=10"

# Enable debate engine
$env:USE_DEBATE_ENGINE = "true"

# Enable real LLM models
$env:USE_REAL_MODELS = "true"

# Set your API keys (choose one or both)
$env:OPENAI_API_KEY = "sk-your-openai-key-here"
$env:ANTHROPIC_API_KEY = "sk-ant-your-anthropic-key-here"

# Optional: Configure model provider and name
$env:MODEL_PROVIDER = "openai"  # or "anthropic"
$env:MODEL_NAME = "gpt-4o-mini"  # or "claude-3-5-sonnet-20241022"
```

**For Git Bash / Linux / macOS:**

```bash
# Set database URL (required)
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident?connect_timeout=10"

# Enable debate engine
export USE_DEBATE_ENGINE="true"

# Enable real LLM models
export USE_REAL_MODELS="true"

# Set your API keys (choose one or both)
export OPENAI_API_KEY="sk-your-openai-key-here"
export ANTHROPIC_API_KEY="sk-ant-your-anthropic-key-here"

# Optional: Configure model provider and name
export MODEL_PROVIDER="openai"  # or "anthropic"
export MODEL_NAME="gpt-4o-mini"  # or "claude-3-5-sonnet-20241022"
```

### Step 3: Restart the API Server

**Stop the current API server** (Ctrl+C in the terminal where it's running), then restart it:

```bash
# Make sure environment variables are set (from Step 2)
# Then start the API server
pnpm --filter @trident/api dev
```

**Expected output:**
```
Configuration:
  NODE_ENV: development
  USE_DEBATE_ENGINE: true
  USE_REAL_MODELS: true
  MODEL_PROVIDER: openai
  MODEL_NAME: gpt-4o-mini
  ...
Database connected successfully
API listening on http://localhost:4000
```

### Step 4: Test LLM Mode

1. **Open the UI** in your browser (usually `http://localhost:8080` or `http://localhost:8082`)
2. **Create a new session** with a query
3. **Answer the inquiry questions** (these will now be LLM-generated if `USE_REAL_MODELS=true`)
4. **Run the debate** - you should see real LLM-generated positions instead of fixtures

## Verification

### Check API Logs

When you run a debate, you should see logs indicating LLM calls:

```
[DEBATE_ENGINE] Generating position for stance: PROPONENT
[DEBATE_ENGINE] Using provider: openai, model: gpt-4o-mini
[DEBATE_ENGINE] Position generated successfully
```

### Check Debate Output

Real LLM responses will:
- Have different content for each query (not the same fixture)
- Include actual reasoning based on your query
- Show evidence citations that match your provided evidence
- Have timestamps and model metadata in the bundle

## Model Configuration

### Supported Providers

**OpenAI:**
- Models: `gpt-4o`, `gpt-4o-mini`, `gpt-4-turbo`, `gpt-3.5-turbo`
- Requires: `OPENAI_API_KEY`
- Supports Structured Outputs: Yes

**Anthropic:**
- Models: `claude-3-5-sonnet-20241022`, `claude-3-opus-20240229`, `claude-3-sonnet-20240229`
- Requires: `ANTHROPIC_API_KEY`
- Supports Structured Outputs: Yes

### Default Model Selection

If `MODEL_PROVIDER` and `MODEL_NAME` are not set:
- Default provider: `openai`
- Default model: `gpt-4o-mini`

## Cost Considerations

**Real LLM mode incurs API costs:**
- Each debate generates multiple LLM calls (positions, critiques, synthesis)
- Costs depend on model and token usage
- Typical debate: ~$0.10-$1.00 depending on model and query complexity

**To minimize costs during development:**
- Use `gpt-4o-mini` (cheaper) instead of `gpt-4o`
- Use stub mode (`USE_REAL_MODELS=false`) for testing UI/contracts
- Only enable real models when testing LLM behavior

## Troubleshooting

### Error: "OPENAI_API_KEY environment variable is required"

**Solution:** Make sure you set `OPENAI_API_KEY` before starting the API server.

```powershell
# PowerShell
$env:OPENAI_API_KEY = "sk-your-key-here"
pnpm --filter @trident/api dev
```

### Error: "API key is invalid" or "401 Unauthorized"

**Solution:** 
- Verify your API key is correct
- Check that your API key has sufficient credits/quota
- For OpenAI: Check https://platform.openai.com/usage
- For Anthropic: Check https://console.anthropic.com/settings/billing

### Still Getting Fixture Answers

**Check:**
1. Is `USE_DEBATE_ENGINE=true` set?
2. Is `USE_REAL_MODELS=true` set?
3. Did you restart the API server after setting environment variables?
4. Check API logs for confirmation of mode

### API Calls Failing

**Check:**
1. Internet connection
2. API key validity
3. Rate limits (check provider dashboard)
4. Model availability (some models may be deprecated)

## Hybrid Mode (Testing)

You can enable debate engine with stub models for testing:

```bash
export USE_DEBATE_ENGINE="true"
export USE_REAL_MODELS="false"  # Uses stub, no API costs
```

This runs the full pipeline but uses deterministic stub responses instead of real LLMs.

## Production Deployment

For production, set these in your deployment environment:

```bash
USE_DEBATE_ENGINE=true
USE_REAL_MODELS=true
OPENAI_API_KEY=sk-...  # Or ANTHROPIC_API_KEY
MODEL_PROVIDER=openai
MODEL_NAME=gpt-4o-mini
```

**Security:** Never commit API keys to git. Use environment variables or secrets management.
