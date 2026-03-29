/**
 * Runtime Configuration Loader
 * 
 * Loads configuration from a JSON file at runtime, allowing the same build
 * artifact to be deployed to multiple environments by changing only the config file.
 * 
 * Strategy:
 * - Build-time: Vite env vars (VITE_*) for development and build-time constants
 * - Runtime: config.json file served with static assets for environment-specific values
 * 
 * Priority:
 * 1. Runtime config.json (if available)
 * 2. Build-time env vars (VITE_*)
 * 3. Defaults
 * 
 * This allows:
 * - Same build artifact for staging/prod
 * - Environment-specific config without rebuilds
 * - Secure token management (not in build artifact)
 */

export interface RuntimeConfig {
  apiBaseUrl?: string;
  ledgerBaseUrl?: string;
  authToken?: string;
  enableDebugPanel?: boolean;
  enableLocalCache?: boolean;
  enableFullVerifier?: boolean;
  verifierPublicKey?: string;
  cacheTtlMs?: number;
  requestTimeoutMs?: number;
  inquiryTimeoutMs?: number;
  debateRunTimeoutMs?: number;
  basePath?: string;
}

let cachedConfig: RuntimeConfig | null = null;
let configLoadPromise: Promise<RuntimeConfig> | null = null;

/**
 * Get base path from Vite or default to "/"
 * This is used before runtime config is loaded
 */
function getInitialBasePath(): string {
  return import.meta.env.BASE_URL || "/";
}

/**
 * Load runtime configuration from config.json
 * 
 * The config.json file should be placed in the public directory and will be
 * served at /config.json. This allows environment-specific configuration
 * without rebuilding the application.
 * 
 * @returns Runtime configuration object
 */
async function loadRuntimeConfig(): Promise<RuntimeConfig> {
  // If already loaded, return cached config
  if (cachedConfig !== null) {
    return cachedConfig;
  }

  // If already loading, return the existing promise
  if (configLoadPromise !== null) {
    return configLoadPromise;
  }

  // Start loading config
  configLoadPromise = (async () => {
    try {
      // Determine config path based on base path
      // Use BASE_URL from Vite (set via --base flag or base config)
      // Note: We can't use runtime config basePath here since we're loading it
      const basePath = getInitialBasePath();
      // Ensure basePath ends with / for proper path joining
      const normalizedBase = basePath.endsWith("/") ? basePath : `${basePath}/`;
      const configPath = `${normalizedBase}config.json`;

      const response = await fetch(configPath, {
        method: "GET",
        headers: {
          "Cache-Control": "no-cache",
        },
      });

      if (!response.ok) {
        // Config file not found or not accessible - use defaults
        console.info("[RuntimeConfig] config.json not found, using build-time defaults");
        cachedConfig = {};
        return cachedConfig;
      }

      const config: RuntimeConfig = await response.json();
      
      // Validate config structure (basic validation)
      if (config && typeof config === "object") {
        cachedConfig = config;
        console.info("[RuntimeConfig] Loaded configuration from config.json");
        return cachedConfig;
      } else {
        console.warn("[RuntimeConfig] Invalid config.json format, using defaults");
        cachedConfig = {};
        return cachedConfig;
      }
    } catch (error) {
      // Network error or invalid JSON - use defaults
      console.warn("[RuntimeConfig] Failed to load config.json:", error);
      cachedConfig = {};
      return cachedConfig;
    }
  })();

  return configLoadPromise;
}

/**
 * Get runtime configuration (synchronous access to cached config)
 * 
 * Note: This returns the cached config. Call loadRuntimeConfig() first
 * to ensure config is loaded.
 * 
 * @returns Cached runtime configuration or empty object
 */
export function getRuntimeConfig(): RuntimeConfig {
  return cachedConfig || {};
}

/**
 * Initialize runtime configuration
 * 
 * Call this during app bootstrap to load configuration before rendering.
 * 
 * @returns Promise that resolves when config is loaded
 */
export async function initRuntimeConfig(): Promise<RuntimeConfig> {
  return loadRuntimeConfig();
}

/**
 * Reset cached configuration (useful for testing)
 */
export function resetRuntimeConfig(): void {
  cachedConfig = null;
  configLoadPromise = null;
}
