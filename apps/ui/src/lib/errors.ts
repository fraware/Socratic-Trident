/**
 * Stable UI Error Taxonomy
 * Maps API errors to a finite set of UI error codes and messages
 */

// ============================================
// Error Codes
// ============================================

export const UI_ERROR_CODES = {
  // Network errors
  NETWORK_OFFLINE: "NETWORK_OFFLINE",
  NETWORK_TIMEOUT: "NETWORK_TIMEOUT",
  NETWORK_ERROR: "NETWORK_ERROR",
  
  // Authentication/Authorization
  AUTH_REQUIRED: "AUTH_REQUIRED",
  AUTH_FORBIDDEN: "AUTH_FORBIDDEN",
  
  // Resource errors
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  
  // Evidence discipline
  EVIDENCE_STRICT_FAIL: "EVIDENCE_STRICT_FAIL",

  /** Model output did not yield enough valid positions (HTTP 424). */
  INSUFFICIENT_POSITIONS: "INSUFFICIENT_POSITIONS",
  
  // Rate limiting
  RATE_LIMITED: "RATE_LIMITED",
  
  // Server errors
  SERVER_ERROR: "SERVER_ERROR",
  SERVICE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
  
  // Client errors
  VALIDATION_ERROR: "VALIDATION_ERROR",
  CONTRACT_MISMATCH: "CONTRACT_MISMATCH",
  VERIFICATION_FAILED: "VERIFICATION_FAILED",
  
  // Unknown
  UNKNOWN: "UNKNOWN",
} as const;

export type UIErrorCode = typeof UI_ERROR_CODES[keyof typeof UI_ERROR_CODES];

// ============================================
// Error Messages
// ============================================

export const UI_ERROR_MESSAGES: Record<UIErrorCode, { title: string; message: string; recoverable: boolean }> = {
  [UI_ERROR_CODES.NETWORK_OFFLINE]: {
    title: "You're offline",
    message: "Please check your internet connection and try again.",
    recoverable: true,
  },
  [UI_ERROR_CODES.NETWORK_TIMEOUT]: {
    title: "Request timed out",
    message: "The server took too long to respond. Please try again.",
    recoverable: true,
  },
  [UI_ERROR_CODES.NETWORK_ERROR]: {
    title: "Connection failed",
    message: "Unable to connect to the server. Please check your connection.",
    recoverable: true,
  },
  [UI_ERROR_CODES.AUTH_REQUIRED]: {
    title: "Authentication required",
    message: "Please sign in to continue.",
    recoverable: false,
  },
  [UI_ERROR_CODES.AUTH_FORBIDDEN]: {
    title: "Access denied",
    message: "You don't have permission to access this resource.",
    recoverable: false,
  },
  [UI_ERROR_CODES.NOT_FOUND]: {
    title: "Not found",
    message: "The requested resource could not be found.",
    recoverable: false,
  },
  [UI_ERROR_CODES.CONFLICT]: {
    title: "Conflict detected",
    message: "This action conflicts with the current state. Please refresh and try again.",
    recoverable: true,
  },
  [UI_ERROR_CODES.EVIDENCE_STRICT_FAIL]: {
    title: "Evidence Discipline Failure",
    message: "The debate could not be completed due to evidence quality issues.",
    recoverable: true,
  },
  [UI_ERROR_CODES.INSUFFICIENT_POSITIONS]: {
    title: "Model output incomplete",
    message:
      "The debate could not be completed because the model did not return enough valid stance outputs. Try again or adjust time budget and provider settings.",
    recoverable: true,
  },
  [UI_ERROR_CODES.RATE_LIMITED]: {
    title: "Too many requests",
    message: "You've made too many requests. Please wait a moment before trying again.",
    recoverable: true,
  },
  [UI_ERROR_CODES.SERVER_ERROR]: {
    title: "Server error",
    message: "Something went wrong on our end. Please try again later.",
    recoverable: true,
  },
  [UI_ERROR_CODES.SERVICE_UNAVAILABLE]: {
    title: "Service unavailable",
    message: "The service is temporarily unavailable. Please try again later.",
    recoverable: true,
  },
  [UI_ERROR_CODES.VALIDATION_ERROR]: {
    title: "Invalid request",
    message: "The request contained invalid data. Please check your input.",
    recoverable: true,
  },
  [UI_ERROR_CODES.CONTRACT_MISMATCH]: {
    title: "Response format error",
    message: "The server response doesn't match the expected format.",
    recoverable: false,
  },
  [UI_ERROR_CODES.VERIFICATION_FAILED]: {
    title: "Verification failed",
    message: "The response could not be cryptographically verified.",
    recoverable: false,
  },
  [UI_ERROR_CODES.UNKNOWN]: {
    title: "Something went wrong",
    message: "An unexpected error occurred. Please try again.",
    recoverable: true,
  },
};

// ============================================
// Structured UI Error
// ============================================

export interface UIError {
  code: UIErrorCode;
  title: string;
  message: string;
  details?: unknown;
  requestId?: string | null;
  httpStatus?: number;
  recoverable: boolean;
  timestamp: number;
}

// ============================================
// Error Mapping Functions
// ============================================

/**
 * Maps an HTTP status code to a UI error code
 */
export function mapHttpStatusToErrorCode(status: number, apiCode?: string): UIErrorCode {
  // Check for specific API codes first
  if (apiCode === "EVIDENCE_STRICT_FAIL") {
    return UI_ERROR_CODES.EVIDENCE_STRICT_FAIL;
  }
  if (apiCode === "TIMEOUT") {
    return UI_ERROR_CODES.NETWORK_TIMEOUT;
  }
  
  // Map by HTTP status
  switch (status) {
    case 0:
      return UI_ERROR_CODES.NETWORK_ERROR;
    case 401:
      return UI_ERROR_CODES.AUTH_REQUIRED;
    case 403:
      return UI_ERROR_CODES.AUTH_FORBIDDEN;
    case 404:
      return UI_ERROR_CODES.NOT_FOUND;
    case 409:
      return UI_ERROR_CODES.CONFLICT;
    case 422:
      return apiCode === "EVIDENCE_STRICT_FAIL" 
        ? UI_ERROR_CODES.EVIDENCE_STRICT_FAIL 
        : UI_ERROR_CODES.VALIDATION_ERROR;
    case 424:
      return apiCode === "INSUFFICIENT_POSITIONS"
        ? UI_ERROR_CODES.INSUFFICIENT_POSITIONS
        : UI_ERROR_CODES.VALIDATION_ERROR;
    case 429:
      return UI_ERROR_CODES.RATE_LIMITED;
    case 500:
      return UI_ERROR_CODES.SERVER_ERROR;
    case 502:
    case 503:
    case 504:
      return UI_ERROR_CODES.SERVICE_UNAVAILABLE;
    default:
      if (status >= 400 && status < 500) {
        return UI_ERROR_CODES.VALIDATION_ERROR;
      }
      if (status >= 500) {
        return UI_ERROR_CODES.SERVER_ERROR;
      }
      return UI_ERROR_CODES.UNKNOWN;
  }
}

/**
 * Creates a structured UIError from an API error
 */
export function createUIError(
  error: unknown,
  requestId?: string | null
): UIError {
  const timestamp = Date.now();
  
  // Handle API errors with status codes
  if (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    "message" in error
  ) {
    const apiError = error as { 
      status: number; 
      message: string; 
      code?: string; 
      details?: unknown 
    };
    
    const code = mapHttpStatusToErrorCode(apiError.status, apiError.code);
    const errorInfo = UI_ERROR_MESSAGES[code];
    
    return {
      code,
      title: errorInfo.title,
      message: apiError.message || errorInfo.message,
      details: apiError.details,
      requestId,
      httpStatus: apiError.status,
      recoverable: errorInfo.recoverable,
      timestamp,
    };
  }
  
  // Handle standard Error objects
  if (error instanceof Error) {
    // Check for network-specific errors
    if (error.name === "AbortError") {
      const errorInfo = UI_ERROR_MESSAGES[UI_ERROR_CODES.NETWORK_TIMEOUT];
      return {
        code: UI_ERROR_CODES.NETWORK_TIMEOUT,
        title: errorInfo.title,
        message: errorInfo.message,
        requestId,
        recoverable: errorInfo.recoverable,
        timestamp,
      };
    }
    
    if (error.message.includes("fetch") || error.message.includes("network")) {
      const errorInfo = UI_ERROR_MESSAGES[UI_ERROR_CODES.NETWORK_ERROR];
      return {
        code: UI_ERROR_CODES.NETWORK_ERROR,
        title: errorInfo.title,
        message: errorInfo.message,
        details: error.message,
        requestId,
        recoverable: errorInfo.recoverable,
        timestamp,
      };
    }
    
    const errorInfo = UI_ERROR_MESSAGES[UI_ERROR_CODES.UNKNOWN];
    return {
      code: UI_ERROR_CODES.UNKNOWN,
      title: errorInfo.title,
      message: error.message || errorInfo.message,
      requestId,
      recoverable: errorInfo.recoverable,
      timestamp,
    };
  }
  
  // Fallback for unknown error types
  const errorInfo = UI_ERROR_MESSAGES[UI_ERROR_CODES.UNKNOWN];
  return {
    code: UI_ERROR_CODES.UNKNOWN,
    title: errorInfo.title,
    message: errorInfo.message,
    details: error,
    requestId,
    recoverable: errorInfo.recoverable,
    timestamp,
  };
}

/**
 * Type guard for UIError
 */
export function isUIError(error: unknown): error is UIError {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    "title" in error &&
    "message" in error &&
    "recoverable" in error &&
    "timestamp" in error
  );
}

/**
 * Checks if an error is an evidence strict fail
 */
export function isEvidenceStrictFailError(error: UIError): boolean {
  return error.code === UI_ERROR_CODES.EVIDENCE_STRICT_FAIL;
}

/**
 * Checks if an error is rate limiting
 */
export function isRateLimitError(error: UIError): boolean {
  return error.code === UI_ERROR_CODES.RATE_LIMITED;
}
