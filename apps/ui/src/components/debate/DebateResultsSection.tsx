import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface DebateResultsSectionProps {
  id?: string;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  headerClassName?: string;
  contentClassName?: string;
  "data-testid"?: string;
}

/**
 * Consistent shell for debate results blocks: hierarchy, spacing, and scanability.
 */
export function DebateResultsSection({
  id,
  title,
  description,
  children,
  className,
  headerClassName,
  contentClassName,
  "data-testid": dataTestId,
}: DebateResultsSectionProps) {
  return (
    <section
      id={id}
      className={cn(
        "rounded-xl border border-border bg-card/50 shadow-sm p-5 md:p-6",
        className
      )}
      data-testid={dataTestId}
    >
      <header className={cn("mb-4", headerClassName)}>
        <h3 className="font-serif text-lg font-semibold text-foreground tracking-tight">
          {title}
        </h3>
        {description ? (
          <p className="text-sm text-muted-foreground mt-1">{description}</p>
        ) : null}
      </header>
      <div className={cn(contentClassName)}>{children}</div>
    </section>
  );
}
