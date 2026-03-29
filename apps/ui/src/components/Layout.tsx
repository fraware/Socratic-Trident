import { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { MockApiBanner } from "@/components/MockApiBanner";
import { SkipLink } from "@/components/SkipLink";
import tridentLogo from "@/assets/Trident-Logo.png";

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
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
              <img
                src={tridentLogo}
                alt="Socratic Trident logo"
                className="h-9 w-9 rounded-md object-contain"
              />
              <div>
                <h1 className="font-serif text-xl font-semibold text-foreground">
                  Socratic Trident
                </h1>
                <p className="text-xs text-muted-foreground hidden sm:block">
                  Transparency-first truth-seeking
                </p>
              </div>
            </Link>
            <nav className="flex items-center gap-2">
              <NavLink
                to="/transparency"
                className={({ isActive }) =>
                  `text-sm px-3 py-1.5 rounded-md transition-colors ${
                    isActive
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent/60"
                  }`
                }
              >
                Transparency
              </NavLink>
            </nav>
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
              <span className="font-mono text-xs">v1.2.9</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
