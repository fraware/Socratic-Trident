import { useState, useEffect, useCallback } from "react";

export type EvidenceStrictness = "log_only" | "warn" | "hard_fail";
export type SynthesisStyle = "minimal" | "detailed" | "crux_focused";

export interface LocalSettings {
  evidenceStrictness: EvidenceStrictness;
  synthesisStyle: SynthesisStyle;
  useDebateEngine: boolean;
  useRealModels: boolean;
}

const STORAGE_KEY = "socratic-trident-settings";

const defaultSettings: LocalSettings = {
  evidenceStrictness: "warn",
  synthesisStyle: "detailed",
  useDebateEngine: true,
  useRealModels: false,
};

function loadSettings(): LocalSettings {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      return { ...defaultSettings, ...parsed };
    }
  } catch (e) {
    console.warn("Failed to load settings from localStorage:", e);
  }
  return defaultSettings;
}

function saveSettings(settings: LocalSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (e) {
    console.warn("Failed to save settings to localStorage:", e);
  }
}

export function useLocalSettings() {
  const [settings, setSettings] = useState<LocalSettings>(loadSettings);

  // Save to localStorage whenever settings change
  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  const updateSetting = useCallback(
    <K extends keyof LocalSettings>(key: K, value: LocalSettings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  const resetSettings = useCallback(() => {
    setSettings(defaultSettings);
  }, []);

  return {
    settings,
    updateSetting,
    resetSettings,
  };
}
