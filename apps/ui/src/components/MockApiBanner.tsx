import { AlertTriangle, Wifi } from "lucide-react";
import { ENABLE_MOCK_API } from "@/lib/config";

/**
 * Banner displayed when Mock API mode is active
 * Shows prominently at the top of the page
 */
export function MockApiBanner() {
  if (!ENABLE_MOCK_API) {
    return null;
  }

  return (
    <div className="bg-warning text-warning-foreground">
      <div className="container max-w-6xl mx-auto px-4 py-2">
        <div className="flex items-center justify-center gap-2 text-sm font-medium">
          <Wifi className="h-4 w-4" />
          <span>Mock API Mode</span>
          <span className="opacity-75">•</span>
          <span className="opacity-75 font-normal">
            All API requests are intercepted with deterministic test data
          </span>
        </div>
      </div>
    </div>
  );
}
