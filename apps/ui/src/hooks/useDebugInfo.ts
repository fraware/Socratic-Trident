import { useState, useCallback } from "react";

export interface VersionHeaders {
  apiVersion: string | null;
  schemasVersion: string | null;
  requestId: string | null;
}

export interface DebugEntry {
  timestamp: number;
  type: "request" | "response" | "error";
  endpoint?: string;
  status?: number;
  message?: string;
  details?: unknown;
  versionHeaders?: VersionHeaders;
}

export interface DebugInfo {
  lastRequestTimestamp: number | null;
  lastResponseStatus: number | null;
  lastError: { message: string; code?: string; details?: unknown } | null;
  lastVersionHeaders: VersionHeaders | null;
  history: DebugEntry[];
}

interface UseDebugInfoResult {
  debugInfo: DebugInfo;
  logRequest: (endpoint: string) => void;
  logResponse: (status: number, message?: string, versionHeaders?: VersionHeaders) => void;
  logError: (error: { message: string; code?: string; details?: unknown }) => void;
  clearDebugInfo: () => void;
}

const MAX_HISTORY = 10;

export function useDebugInfo(): UseDebugInfoResult {
  const [debugInfo, setDebugInfo] = useState<DebugInfo>({
    lastRequestTimestamp: null,
    lastResponseStatus: null,
    lastError: null,
    lastVersionHeaders: null,
    history: [],
  });

  const addToHistory = useCallback((entry: DebugEntry) => {
    setDebugInfo((prev) => ({
      ...prev,
      history: [entry, ...prev.history].slice(0, MAX_HISTORY),
    }));
  }, []);

  const logRequest = useCallback(
    (endpoint: string) => {
      const timestamp = Date.now();
      setDebugInfo((prev) => ({
        ...prev,
        lastRequestTimestamp: timestamp,
        lastError: null, // Clear error on new request
      }));
      addToHistory({
        timestamp,
        type: "request",
        endpoint,
      });
    },
    [addToHistory]
  );

  const logResponse = useCallback(
    (status: number, message?: string, versionHeaders?: VersionHeaders) => {
      const timestamp = Date.now();
      setDebugInfo((prev) => ({
        ...prev,
        lastResponseStatus: status,
        lastVersionHeaders: versionHeaders || prev.lastVersionHeaders,
      }));
      addToHistory({
        timestamp,
        type: "response",
        status,
        message,
        versionHeaders,
      });
    },
    [addToHistory]
  );

  const logError = useCallback(
    (error: { message: string; code?: string; details?: unknown }) => {
      const timestamp = Date.now();
      setDebugInfo((prev) => ({
        ...prev,
        lastError: error,
        lastResponseStatus: null,
      }));
      addToHistory({
        timestamp,
        type: "error",
        message: error.message,
        details: error,
      });
    },
    [addToHistory]
  );

  const clearDebugInfo = useCallback(() => {
    setDebugInfo({
      lastRequestTimestamp: null,
      lastResponseStatus: null,
      lastError: null,
      lastVersionHeaders: null,
      history: [],
    });
  }, []);

  return {
    debugInfo,
    logRequest,
    logResponse,
    logError,
    clearDebugInfo,
  };
}
