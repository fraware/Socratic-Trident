import { useState } from "react";
import { Share2, Link2, Hash, Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/Toast";
import type { ResponseBundle, CommitReceipt } from "@/lib/types";

interface ShareControlsProps {
  bundle: ResponseBundle;
  receipt: CommitReceipt;
}

export function ShareControls({ bundle, receipt }: ShareControlsProps) {
  const toast = useToast();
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
      toast.success("Copied", "Value copied to clipboard");
    } catch {
      toast.error("Copy failed", "Unable to copy to clipboard");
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

  const previewValue = (value: string) =>
    value.length > 28 ? `${value.slice(0, 12)}...${value.slice(-12)}` : value;

  const rows = [
    bundleHash ? { key: "bundleHash", label: "Bundle hash", value: bundleHash } : null,
    sthRoot ? { key: "sthRoot", label: "Merkle root", value: sthRoot } : null,
    receipt.commit_id ? { key: "commitId", label: "Commit ID", value: receipt.commit_id } : null,
  ].filter((item): item is { key: string; label: string; value: string } => item !== null);

  return (
    <div className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-primary/10 rounded-full">
          <Share2 className="h-4 w-4 text-primary" />
        </div>
        <div>
          <h4 className="font-medium text-foreground">Share & reference</h4>
          <p className="text-xs text-muted-foreground">
            Copy link and verification identifiers for this run.
          </p>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <Button
          variant="outline"
          size="sm"
          onClick={copyPageUrl}
          className="justify-start"
        >
          {copiedItem === "url" ? (
            <Check className="h-4 w-4 mr-2 text-pro" />
          ) : (
            <Link2 className="h-4 w-4 mr-2" />
          )}
          {copiedItem === "url" ? "Copied link" : "Copy page link"}
        </Button>

        <Button
          variant="outline"
          size="sm"
          onClick={copyBundleAndSth}
          className="justify-start"
          disabled={!bundleHash && !sthRoot}
        >
          {copiedItem === "hashes" ? (
            <Check className="h-4 w-4 mr-2 text-pro" />
          ) : (
            <Hash className="h-4 w-4 mr-2" />
          )}
          {copiedItem === "hashes" ? "Copied verification set" : "Copy verification set"}
        </Button>
      </div>

      <div className="grid gap-2 md:grid-cols-3">
        {rows.map((row) => (
          <div key={row.key} className="rounded-lg border border-border bg-muted/20 p-2.5">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">{row.label}</p>
            <div className="flex items-center justify-between gap-2">
              <code className="text-xs font-mono truncate">{previewValue(row.value)}</code>
              <button
                type="button"
                onClick={() => handleCopy(row.value, row.key)}
                className="p-1 hover:bg-muted rounded transition-colors"
                title={`Copy ${row.label}`}
              >
                {copiedItem === row.key ? (
                  <Check className="h-3 w-3 text-pro" />
                ) : (
                  <Copy className="h-3 w-3 text-muted-foreground" />
                )}
              </button>
            </div>
          </div>
        ))}
      </div>

      <p className="text-[11px] text-muted-foreground">
        Share only with collaborators who need to reference or verify this specific debate.
      </p>
    </div>
  );
}