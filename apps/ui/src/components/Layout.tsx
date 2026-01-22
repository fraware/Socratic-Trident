import { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Shield, Scale, FileCheck, Triangle } from "lucide-react";
import { getApiHost, ENABLE_MOCK_API } from "@/lib/config";
import { MockApiBanner } from "@/components/MockApiBanner";
import { SkipLink } from "@/components/SkipLink";

interface LayoutProps {
  children: ReactNode;
}

const contracts = [
  { icon: Shield, label: "Ask-before-answer" },
  { icon: Scale, label: "Default dissent" },
  { icon: FileCheck, label: "Verifiable receipts" },
];

export function Layout({ children }: LayoutProps) {
  const apiHost = ENABLE_MOCK_API ? "mock" : getApiHost();

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Skip Navigation Link - must be first focusable element */}
      <SkipLink />
      
      {/* Mock API Banner */}
      <MockApiBanner />
      {/* Header */}
      <header className="border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-50">
        <div className="container max-w-6xl mx-auto px-4 py-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            {/* Logo and Title */}
            <Link to="/" className="flex items-center gap-3 group">
              <div className="p-2 bg-primary rounded-lg group-hover:bg-primary/90 transition-colors">
                <Triangle className="h-5 w-5 text-primary-foreground" />
              </div>
              <div>
                <h1 className="font-serif text-xl font-semibold text-foreground">
                  Socratic Trident
                </h1>
                <p className="text-xs text-muted-foreground hidden sm:block">
                  Transparency-first truth-seeking
                </p>
              </div>
            </Link>

            {/* Contracts + Env */}
            <div className="flex flex-wrap items-center gap-2">
              {contracts.map(({ icon: Icon, label }) => (
                <div key={label} className="contract-badge">
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </div>
              ))}
              <div className="env-chip ml-2">
                API: {apiHost}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content - target for skip link */}
      <main id="main" className="flex-1 container max-w-6xl mx-auto px-4 py-8">
        {children}
      </main>

      {/* Footer */}
      <footer className="border-t border-border py-6 mt-auto">
        <div className="container max-w-6xl mx-auto px-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-muted-foreground">
            <p>
              Built on epistemic integrity • All debates are cryptographically logged
            </p>
            <div className="flex items-center gap-4">
              <span className="font-mono text-xs">v0.1.0</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
