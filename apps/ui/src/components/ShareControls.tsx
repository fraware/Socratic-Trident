import { useState } from "react";
import {
  Share2,
  Link2,
  Hash,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ResponseBundle, CommitReceipt } from "@/lib/types";

interface ShareControlsProps {
  bundle: ResponseBundle;
  receipt: CommitReceipt;
}

export function ShareControls({ bundle, receipt }: ShareControlsProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [copiedItem, setCopiedItem] = useState<string | null>(null);

  const bundleHash =
    bundle.commitment?.bundle_hash || receipt.bundle_hash || receipt.leaf_hash;
  const sthRoot =
    receipt.sth?.sha256_root_hash || receipt.sth?.root_hash;

  const handleCopy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedItem(label);
      setTimeout(() => setCopiedItem(null), 2000);
    } catch (e) {
      console.error("Failed to copy:", e);
    }
  };

  const copyPageUrl = () => {
    handleCopy(window.location.href, "url");
  };

  const copyBundleAndSth = () => {
    const parts: string[] = [];
    if (bundleHash) {
      parts.push(`Bundle Hash: ${bundleHash}`);
    }
    if (sthRoot) {
      parts.push(`STH Root: ${sthRoot}`);
    }
    if (receipt.commit_id) {
      parts.push(`Commit ID: ${receipt.commit_id}`);
    }
    handleCopy(parts.join("\n"), "hashes");
  };

  return (
    <div className="bg-muted/30 border border-border rounded-lg overflow-hidden">
      {/* Header */}
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full flex items-center justify-between p-4 hover:bg-muted/50 transition-colors text-left"
      >
        <div className="flex items-center gap-3">
          <div className="p-2 bg-primary/10 rounded-full">
            <Share2 className="h-4 w-4 text-primary" />
          </div>
          <div>
            <h4 className="font-medium text-foreground">Share & Reference</h4>
            <p className="text-xs text-muted-foreground">
              Copy identifiers for external reference
            </p>
          </div>
        </div>
        {isExpanded ? (
          <ChevronUp className="h-4 w-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        )}
      </button>

      {/* Expanded content */}
      {isExpanded && (
        <div className="border-t border-border p-4 space-y-4 animate-fade-in">
          {/* Notice */}
          <p className="text-xs text-muted-foreground bg-muted/50 p-3 rounded">
            These values are for reference and verification. They do not imply
            public hosting of this debate. Share with collaborators who need to
            verify or reference this result.
          </p>

          {/* Copy actions */}
          <div className="space-y-2">
            {/* Copy page URL */}
            <Button
              variant="outline"
              size="sm"
              onClick={copyPageUrl}
              className="w-full justify-start"
            >
              {copiedItem === "url" ? (
                <Check className="h-4 w-4 mr-2 text-pro" />
              ) : (
                <Link2 className="h-4 w-4 mr-2" />
              )}
              {copiedItem === "url" ? "Copied!" : "Copy page URL"}
            </Button>

            {/* Copy bundle hash + STH */}
            <Button
              variant="outline"
              size="sm"
              onClick={copyBundleAndSth}
              className="w-full justify-start"
              disabled={!bundleHash && !sthRoot}
            >
              {copiedItem === "hashes" ? (
                <Check className="h-4 w-4 mr-2 text-pro" />
              ) : (
                <Hash className="h-4 w-4 mr-2" />
              )}
              {copiedItem === "hashes"
                ? "Copied!"
                : "Copy bundle hash + STH root"}
            </Button>
          </div>

          {/* Hash previews */}
          <div className="space-y-2 pt-2 border-t border-border">
            {bundleHash && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  Bundle Hash:
                </span>
                <div className="flex items-center gap-1">
                  <code className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded">
                    {bundleHash.slice(0, 12)}...
                  </code>
                  <button
                    onClick={() => handleCopy(bundleHash, "bundleHash")}
                    className="p-1 hover:bg-muted rounded transition-colors"
                    title="Copy full hash"
                  >
                    {copiedItem === "bundleHash" ? (
                      <Check className="h-3 w-3 text-pro" />
                    ) : (
                      <Copy className="h-3 w-3 text-muted-foreground" />
                    )}
                  </button>
                </div>
              </div>
            )}
            {sthRoot && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">STH Root:</span>
                <div className="flex items-center gap-1">
                  <code className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded">
                    {sthRoot.slice(0, 12)}...
                  </code>
                  <button
                    onClick={() => handleCopy(sthRoot, "sthRoot")}
                    className="p-1 hover:bg-muted rounded transition-colors"
                    title="Copy full hash"
                  >
                    {copiedItem === "sthRoot" ? (
                      <Check className="h-3 w-3 text-pro" />
                    ) : (
                      <Copy className="h-3 w-3 text-muted-foreground" />
                    )}
                  </button>
                </div>
              </div>
            )}
            {receipt.commit_id && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  Commit ID:
                </span>
                <div className="flex items-center gap-1">
                  <code className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded">
                    {receipt.commit_id.slice(0, 12)}...
                  </code>
                  <button
                    onClick={() => handleCopy(receipt.commit_id, "commitId")}
                    className="p-1 hover:bg-muted rounded transition-colors"
                    title="Copy full ID"
                  >
                    {copiedItem === "commitId" ? (
                      <Check className="h-3 w-3 text-pro" />
                    ) : (
                      <Copy className="h-3 w-3 text-muted-foreground" />
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}