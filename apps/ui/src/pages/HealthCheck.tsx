/**
 * Health Check / Smoke Page
 * 
 * Provides a simple health check endpoint that:
 * - Renders successfully (indicates app is working)
 * - Displays configuration (safe values only, no secrets)
 * - Shows version information
 * - Can be used for deployment verification
 */

import { useEffect, useState } from "react";
import { Layout } from "@/components/Layout";
import { getRuntimeConfig } from "@/lib/runtime-config";
import {
  TRIDENT_API_BASE_URL,
  TRIDENT_LEDGER_BASE_URL,
  TRIDENT_AUTH_TOKEN,
  ENABLE_DEBUG_PANEL,
  ENABLE_LOCAL_CACHE,
  ENABLE_FULL_VERIFIER,
  CACHE_TTL_MS,
  REQUEST_TIMEOUT_MS,
  getBasePath,
  UI_EXPECTED_VERSIONS,
} from "@/lib/config";
import { CheckCircle, XCircle, AlertCircle, Info } from "lucide-react";

interface HealthStatus {
  status: "healthy" | "degraded" | "unhealthy";
  checks: Array<{
    name: string;
    status: "ok" | "warning" | "error";
    message: string;
  }>;
}

export default function HealthCheckPage() {
  const [healthStatus, setHealthStatus] = useState<HealthStatus | null>(null);
  const [configLoaded, setConfigLoaded] = useState(false);

  useEffect(() => {
    // Perform health checks
    const checks: HealthStatus["checks"] = [];

    // Check 1: Runtime config loaded
    const runtimeConfig = getRuntimeConfig();
    if (Object.keys(runtimeConfig).length > 0) {
      checks.push({
        name: "Runtime Config",
        status: "ok",
        message: "Runtime configuration loaded from config.json",
      });
      setConfigLoaded(true);
    } else {
      checks.push({
        name: "Runtime Config",
        status: "warning",
        message: "Using build-time defaults (config.json not found or empty)",
      });
    }

    // Check 2: API URL configured
    if (TRIDENT_API_BASE_URL && TRIDENT_API_BASE_URL !== "http://localhost:4000") {
      checks.push({
        name: "API Configuration",
        status: "ok",
        message: `API URL: ${TRIDENT_API_BASE_URL}`,
      });
    } else if (TRIDENT_API_BASE_URL === "") {
      checks.push({
        name: "API Configuration",
        status: "ok",
        message: "Same-origin /v1 (Vite dev proxy → http://localhost:4000)",
      });
    } else {
      checks.push({
        name: "API Configuration",
        status: "warning",
        message: "Using default API URL (localhost:4000)",
      });
    }

    // Check 3: Base path
    const basePath = getBasePath();
    if (basePath && basePath !== "/") {
      checks.push({
        name: "Base Path",
        status: "ok",
        message: `Base path: ${basePath}`,
      });
    } else {
      checks.push({
        name: "Base Path",
        status: "ok",
        message: "Base path: / (root)",
      });
    }

    // Check 4: Feature flags
    const featureFlags = [
      { name: "Debug Panel", enabled: ENABLE_DEBUG_PANEL },
      { name: "Local Cache", enabled: ENABLE_LOCAL_CACHE },
      { name: "Full Verifier", enabled: ENABLE_FULL_VERIFIER },
    ];

    featureFlags.forEach((flag) => {
      checks.push({
        name: flag.name,
        status: flag.enabled ? "ok" : "warning",
        message: flag.enabled ? "Enabled" : "Disabled",
      });
    });

    // Determine overall status
    const hasErrors = checks.some((c) => c.status === "error");
    const hasWarnings = checks.some((c) => c.status === "warning");
    const status: HealthStatus["status"] = hasErrors
      ? "unhealthy"
      : hasWarnings
      ? "degraded"
      : "healthy";

    setHealthStatus({ status, checks });
  }, []);

  const getStatusIcon = (status: HealthStatus["status"]) => {
    switch (status) {
      case "healthy":
        return <CheckCircle className="h-6 w-6 text-green-600" />;
      case "degraded":
        return <AlertCircle className="h-6 w-6 text-yellow-600" />;
      case "unhealthy":
        return <XCircle className="h-6 w-6 text-red-600" />;
    }
  };

  const getCheckIcon = (status: string) => {
    switch (status) {
      case "ok":
        return <CheckCircle className="h-4 w-4 text-green-600" />;
      case "warning":
        return <AlertCircle className="h-4 w-4 text-yellow-600" />;
      case "error":
        return <XCircle className="h-4 w-4 text-red-600" />;
      default:
        return <Info className="h-4 w-4 text-gray-400" />;
    }
  };

  return (
    <Layout>
      <div className="container mx-auto px-4 py-8 max-w-4xl">
        <div className="bg-card border border-border rounded-lg shadow-lg p-6">
          <div className="flex items-center gap-3 mb-6">
            {healthStatus && getStatusIcon(healthStatus.status)}
            <h1 className="text-2xl font-bold">Health Check</h1>
          </div>

          {healthStatus && (
            <div className="space-y-4">
              <div className="bg-muted/50 rounded p-4">
                <h2 className="font-semibold mb-2">System Status</h2>
                <p className="text-sm text-muted-foreground">
                  Status: <span className="font-medium capitalize">{healthStatus.status}</span>
                </p>
              </div>

              <div>
                <h2 className="font-semibold mb-3">Health Checks</h2>
                <div className="space-y-2">
                  {healthStatus.checks.map((check, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-3 p-3 bg-muted/30 rounded border border-border"
                    >
                      {getCheckIcon(check.status)}
                      <div className="flex-1">
                        <p className="font-medium text-sm">{check.name}</p>
                        <p className="text-xs text-muted-foreground">{check.message}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h2 className="font-semibold mb-3">Configuration</h2>
                <div className="bg-muted/30 rounded p-4 space-y-2 text-sm font-mono">
                  <div>
                    <span className="text-muted-foreground">API URL:</span>{" "}
                    <span className="text-foreground">{TRIDENT_API_BASE_URL}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Ledger URL:</span>{" "}
                    <span className="text-foreground">{TRIDENT_LEDGER_BASE_URL}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Base Path:</span>{" "}
                    <span className="text-foreground">{getBasePath()}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Cache TTL:</span>{" "}
                    <span className="text-foreground">
                      {Math.round(CACHE_TTL_MS / 1000 / 60 / 60)} hours
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Request Timeout:</span>{" "}
                    <span className="text-foreground">
                      {Math.round(REQUEST_TIMEOUT_MS / 1000)} seconds
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Auth Token:</span>{" "}
                    <span className="text-foreground">
                      {TRIDENT_AUTH_TOKEN ? "***configured***" : "not set"}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <h2 className="font-semibold mb-3">Version Information</h2>
                <div className="bg-muted/30 rounded p-4 space-y-2 text-sm">
                  <div>
                    <span className="text-muted-foreground">Expected API Version:</span>{" "}
                    <span className="font-medium">{UI_EXPECTED_VERSIONS.display.api}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Expected Schema Versions:</span>{" "}
                    <span className="font-medium">{UI_EXPECTED_VERSIONS.display.schemas}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Build Mode:</span>{" "}
                    <span className="font-medium">
                      {import.meta.env.PROD ? "Production" : "Development"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Config Source:</span>{" "}
                    <span className="font-medium">
                      {configLoaded ? "Runtime (config.json)" : "Build-time (env vars)"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-border">
                <p className="text-xs text-muted-foreground">
                  This page can be used to verify deployment and check configuration. Access at{" "}
                  <code className="bg-muted px-1 py-0.5 rounded">/health</code>
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
