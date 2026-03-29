/**
 * Sticky mini-TOC for long debate results (anchors + skip targets).
 */

import { cn } from "@/lib/utils";

export interface ResultsSectionNavProps {
  hasSynthesis: boolean;
  hasArgumentGraph: boolean;
  showDecisionSupportSection: boolean;
  showEvidenceStrengthSection: boolean;
  showScenarioSimulatorSection: boolean;
  showTournamentSection: boolean;
  showRoundsSection: boolean;
  className?: string;
}

const linkClass =
  "block w-full text-left text-sm text-muted-foreground rounded-md px-2 py-1.5 -mx-2 " +
  "hover:text-foreground hover:bg-muted/80 transition-colors " +
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 " +
  "focus-visible:ring-offset-background";

export function ResultsSectionNav({
  hasSynthesis,
  hasArgumentGraph,
  showDecisionSupportSection,
  showEvidenceStrengthSection,
  showScenarioSimulatorSection,
  showTournamentSection,
  showRoundsSection,
  className,
}: ResultsSectionNavProps) {
  return (
    <nav
      className={cn(
        "rounded-xl border border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80 p-3 shadow-sm",
        "xl:shadow-md xl:p-4",
        className
      )}
      aria-label="Results sections"
    >
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
        On this page
      </p>
      <ul className="flex flex-col gap-0.5">
        <li>
          <a href="#results-positions" className={linkClass}>
            Positions
          </a>
        </li>
        {hasSynthesis && (
          <li>
            <a href="#results-synthesis" className={linkClass}>
              Synthesis
            </a>
          </li>
        )}
        {hasArgumentGraph && (
          <li>
            <a href="#results-argument-graph" className={linkClass}>
              Argument graph
            </a>
          </li>
        )}
        {showDecisionSupportSection && (
          <li>
            <a href="#results-decision-support" className={linkClass}>
              Decision support
            </a>
          </li>
        )}
        {showEvidenceStrengthSection && (
          <li>
            <a href="#results-evidence-strength" className={linkClass}>
              Evidence strength
            </a>
          </li>
        )}
        {showScenarioSimulatorSection && (
          <li>
            <a href="#results-scenario-simulator" className={linkClass}>
              Scenario simulator
            </a>
          </li>
        )}
        {showTournamentSection && (
          <li>
            <a href="#results-tournament" className={linkClass}>
              Tournament
            </a>
          </li>
        )}
        {showRoundsSection && (
          <li>
            <a href="#results-rounds" className={linkClass}>
              Rounds
            </a>
          </li>
        )}
        <li>
          <a href="#results-export" className={linkClass}>
            Share & export
          </a>
        </li>
        <li>
          <a href="#results-verification" className={linkClass}>
            Verification
          </a>
        </li>
      </ul>
    </nav>
  );
}
