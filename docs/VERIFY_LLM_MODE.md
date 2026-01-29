# Verifying LLM Mode is Enabled

This guide helps you verify that LLM-based answers are actually being used instead of fixtures.

## Quick Verification Steps

### 1. Check API Server Logs

When you start the API server, you should see:

```
[ENV] Loaded X variables from .env file
Configuration:
  NODE_ENV: development
  USE_DEBATE_ENGINE: true
  USE_REAL_MODELS: true
  MODEL_PROVIDER: openai
  MODEL_NAME: gpt-4o
  OPENAI_API_KEY: ***SET***
  ANTHROPIC_API_KEY: ***SET***
```

**If you see:**
- `USE_DEBATE_ENGINE: false` → Still in fixture mode
- `USE_REAL_MODELS: false` → Still using stub models
- `OPENAI_API_KEY: NOT SET` → API key not loaded

### 2. Check During Debate Generation

When you run a debate, you should see logs like:

```
[BUNDLE] Using debate engine mode (USE_DEBATE_ENGINE=true)
[BUNDLE] LLM mode: REAL MODELS (USE_REAL_MODELS=true)
[BUNDLE] Model provider: openai, model: gpt-4o
[INQUIRY] Generating questions - LLM mode: REAL MODELS, provider: openai, model: gpt-4o
[DEBATE_ENGINE] Generating position for stance: PROPONENT
[DEBATE_ENGINE] Using provider: openai, model: gpt-4o
```

**If you see:**
- `[BUNDLE] Using fixture mode` → `.env` not loaded or `USE_DEBATE_ENGINE=false`
- `LLM mode: STUB MODE` → `USE_REAL_MODELS=false` or API key missing

### 3. Test with Different Queries

**Fixture mode:** Same answers every time (hardcoded)
**LLM mode:** Different answers for different queries

Try these tests:
1. Query: "Should we invest in renewable energy?"
2. Query: "Should we invest in nuclear energy?"
3. Query: "Should we invest in fossil fuels?"

If LLM mode is working, you'll get different positions for each query.

## Common Issues

### Issue 1: `.env` File Not Loaded

**Symptoms:**
- Logs show `USE_DEBATE_ENGINE: false` even though `.env` has `USE_DEBATE_ENGINE=true`
- No `[ENV] Loaded X variables from .env file` message

**Solution:**
1. Make sure `.env` file is in the project root (same directory as `package.json`)
2. Restart the API server after creating/modifying `.env`
3. Check that `.env` file has no syntax errors (no spaces around `=`)

### Issue 2: DATABASE_URL Wrong for Local Development

**Your `.env` has:**
```
DATABASE_URL=postgresql://trident:trident_prod@postgres:5432/trident
```

**For local development (outside Docker), change to:**
```
DATABASE_URL=postgresql://trident:trident_dev@127.0.0.1:5433/trident?connect_timeout=10
```

**Note:** The `postgres` hostname only works inside Docker containers. For local development, use `127.0.0.1:5433`.

### Issue 3: API Keys Not Working

**Symptoms:**
- Logs show `OPENAI_API_KEY: ***SET***` but debates still use fixtures
- Error messages about API authentication

**Solution:**
1. Verify API keys are valid:
   - OpenAI: Check https://platform.openai.com/api-keys
   - Anthropic: Check https://console.anthropic.com/settings/keys
2. Check API key format:
   - OpenAI: Should start with `sk-`
   - Anthropic: Should start with `sk-ant-`
3. Check API key has credits/quota
4. Verify no extra spaces or quotes in `.env` file

### Issue 4: Still Getting Fixture Answers

**Check:**
1. Did you restart the API server after setting `.env`?
2. Is `.env` file in the correct location (project root)?
3. Are there any errors in API server logs?
4. Try setting environment variables manually in PowerShell to test:

```powershell
$env:USE_DEBATE_ENGINE = "true"
$env:USE_REAL_MODELS = "true"
$env:OPENAI_API_KEY = "sk-your-key"
pnpm --filter @trident/api dev
```

## Testing LLM Mode

### Test 1: Inquiry Questions

**Stub mode:** Always returns the same 5 questions
**LLM mode:** Questions vary based on your query

**Test:**
1. Create a session with query: "Should we build a new bridge?"
2. Check if questions are relevant to bridges/infrastructure
3. Create another session with query: "Should we invest in AI research?"
4. Check if questions are different and relevant to AI/research

### Test 2: Debate Positions

**Stub mode:** Same positions every time (from fixture)
**LLM mode:** Positions vary based on query and evidence

**Test:**
1. Run a debate with query: "Should we invest in renewable energy?"
2. Note the positions and arguments
3. Run another debate with the same query
4. In LLM mode, positions should be similar but not identical (some variation is normal)
5. In fixture mode, positions will be exactly the same

### Test 3: API Response Time

**Stub mode:** Very fast (< 1 second)
**LLM mode:** Slower (5-30 seconds depending on model and query complexity)

**Note:** This is not a definitive test, but real LLM calls take longer.

## Debugging Commands

### Check Environment Variables in API Server

Add this temporarily to `apps/api/src/server.ts` after the .env loading:

```typescript
console.log("DEBUG - Environment variables:");
console.log("  USE_DEBATE_ENGINE:", process.env.USE_DEBATE_ENGINE);
console.log("  USE_REAL_MODELS:", process.env.USE_REAL_MODELS);
console.log("  MODEL_PROVIDER:", process.env.MODEL_PROVIDER);
console.log("  MODEL_NAME:", process.env.MODEL_NAME);
console.log("  OPENAI_API_KEY:", process.env.OPENAI_API_KEY ? "SET" : "NOT SET");
```

### Verify .env File Location

```bash
# From project root
ls -la .env

# Should show .env file
# If not found, check if you're in the right directory
pwd
```

### Test API Key Manually

```bash
# Test OpenAI API key
curl https://api.openai.com/v1/models \
  -H "Authorization: Bearer $OPENAI_API_KEY"

# Should return list of models, not an error
```

## Expected Behavior

### When LLM Mode is Working:

1. **Inquiry Questions:** Contextual, query-specific questions (not always the same 5)
2. **Debate Positions:** Arguments relevant to your specific query
3. **Synthesis:** Summary that reflects your actual debate
4. **API Logs:** Show LLM provider calls and model usage
5. **Response Time:** Slower than fixture mode (5-30 seconds)

### When Still in Fixture Mode:

1. **Inquiry Questions:** Always the same 5 stub questions
2. **Debate Positions:** Same hardcoded positions regardless of query
3. **Synthesis:** Same synthesis every time
4. **API Logs:** Show "Using fixture mode" message
5. **Response Time:** Very fast (< 1 second)

## Next Steps

If LLM mode is still not working after checking the above:

1. Check API server logs for errors
2. Verify `.env` file syntax (no spaces around `=`)
3. Try setting environment variables manually in PowerShell
4. Check that API keys are valid and have credits
5. Verify DATABASE_URL is correct for your setup (Docker vs local)
