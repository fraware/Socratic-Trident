import { useState } from "react";
import { ChevronDown, ChevronUp, Settings, RotateCcw, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useLocalSettings,
  type EvidenceStrictness,
  type SynthesisStyle,
} from "@/hooks/useLocalSettings";

const evidenceOptions: { value: EvidenceStrictness; label: string; desc: string }[] = [
  { value: "log_only", label: "Log only", desc: "Record violations but continue" },
  { value: "warn", label: "Warn", desc: "Show warnings but allow completion" },
  { value: "hard_fail", label: "Hard fail", desc: "Block on any violation" },
];

const synthesisOptions: { value: SynthesisStyle; label: string; desc: string }[] = [
  { value: "minimal", label: "Minimal", desc: "Brief summary only" },
  { value: "detailed", label: "Detailed", desc: "Comprehensive analysis" },
  { value: "crux_focused", label: "Crux-focused", desc: "Focus on key disagreements" },
];

export function LocalSettingsPanel() {
  const [isOpen, setIsOpen] = useState(false);
  const { settings, updateSetting, resetSettings } = useLocalSettings();

  return (
    <div className="border border-border rounded-lg bg-card overflow-hidden">
      {/* Header - Always visible */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between p-4 text-left hover:bg-muted/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <Settings className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium text-foreground">Run settings (local)</span>
        </div>
        {isOpen ? (
          <ChevronUp className="h-4 w-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        )}
      </button>

      {/* Collapsible content */}
      {isOpen && (
        <div className="px-4 pb-4 space-y-5 border-t border-border pt-4 animate-fade-in">
          {/* Evidence Strictness */}
          <div className="space-y-2">
            <Label htmlFor="evidence-strictness" className="text-sm font-medium">
              Evidence strictness
            </Label>
            <Select
              value={settings.evidenceStrictness}
              onValueChange={(value) =>
                updateSetting("evidenceStrictness", value as EvidenceStrictness)
              }
            >
              <SelectTrigger id="evidence-strictness" className="w-full bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-popover border border-border shadow-lg z-50">
                {evidenceOptions.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    <div className="flex flex-col">
                      <span>{opt.label}</span>
                      <span className="text-xs text-muted-foreground">{opt.desc}</span>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Synthesis Style */}
          <div className="space-y-2">
            <Label htmlFor="synthesis-style" className="text-sm font-medium">
              Synthesis style
            </Label>
            <Select
              value={settings.synthesisStyle}
              onValueChange={(value) =>
                updateSetting("synthesisStyle", value as SynthesisStyle)
              }
            >
              <SelectTrigger id="synthesis-style" className="w-full bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-popover border border-border shadow-lg z-50">
                {synthesisOptions.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    <div className="flex flex-col">
                      <span>{opt.label}</span>
                      <span className="text-xs text-muted-foreground">{opt.desc}</span>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Toggles */}
          <div className="space-y-4 pt-2">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="debate-engine" className="text-sm font-medium">
                  Use debate engine
                </Label>
                <p className="text-xs text-muted-foreground">
                  Run structured multi-agent debate
                </p>
              </div>
              <Switch
                id="debate-engine"
                checked={settings.useDebateEngine}
                onCheckedChange={(checked) => updateSetting("useDebateEngine", checked)}
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="real-models" className="text-sm font-medium">
                  Use real models
                </Label>
                <p className="text-xs text-muted-foreground">
                  Connect to production LLM endpoints
                </p>
              </div>
              <Switch
                id="real-models"
                checked={settings.useRealModels}
                onCheckedChange={(checked) => updateSetting("useRealModels", checked)}
              />
            </div>
          </div>

          {/* Footer note + reset */}
          <div className="flex items-start justify-between pt-3 border-t border-border">
            <div className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <Info className="h-3 w-3 mt-0.5 shrink-0" />
              <span>Settings are stored locally; backend support may vary.</span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={resetSettings}
              className="text-xs h-7"
            >
              <RotateCcw className="h-3 w-3 mr-1" />
              Reset
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
