import { useEffect, useCallback, useRef } from "react";

/**
 * Keyboard shortcut hook for triggering actions via Ctrl+Enter / Cmd+Enter
 * 
 * Features:
 * - Works with both Ctrl (Windows/Linux) and Cmd (macOS)
 * - Respects disabled state and loading state
 * - Ignores when focus is in textarea (unless explicitly enabled)
 * - Tracks in-flight state to prevent duplicate triggers
 */

interface UseKeyboardShortcutOptions {
  /** Callback to execute when shortcut is triggered */
  onTrigger: () => void;
  /** Whether the shortcut is enabled */
  enabled?: boolean;
  /** Whether a request is currently in flight (prevents re-trigger) */
  isLoading?: boolean;
  /** Allow triggering from within textarea elements */
  allowInTextarea?: boolean;
  /** Key combination (default: Enter with Ctrl/Cmd) */
  key?: string;
}

export function useKeyboardShortcut({
  onTrigger,
  enabled = true,
  isLoading = false,
  allowInTextarea = false,
  key = "Enter",
}: UseKeyboardShortcutOptions) {
  // Track if we're currently processing to prevent double-triggers
  const isProcessingRef = useRef(false);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      // Check for Ctrl+Enter or Cmd+Enter
      const isModifierPressed = e.ctrlKey || e.metaKey;
      const isCorrectKey = e.key === key;

      if (!isModifierPressed || !isCorrectKey) {
        return;
      }

      // Don't trigger if disabled or loading
      if (!enabled || isLoading) {
        return;
      }

      // Don't trigger if already processing
      if (isProcessingRef.current) {
        return;
      }

      // Check if focus is in a textarea (unless explicitly allowed)
      const activeElement = document.activeElement;
      if (!allowInTextarea && activeElement instanceof HTMLTextAreaElement) {
        return;
      }

      // Check if focus is in an input (for form submission behavior)
      // Allow in inputs since they don't have multi-line behavior
      
      // Check if focus is inside a modal/drawer with focus trap
      // The shortcut should work even inside modals if enabled
      
      e.preventDefault();
      e.stopPropagation();

      // Set processing flag briefly to prevent double-triggers
      isProcessingRef.current = true;
      setTimeout(() => {
        isProcessingRef.current = false;
      }, 100);

      onTrigger();
    },
    [onTrigger, enabled, isLoading, allowInTextarea, key]
  );

  useEffect(() => {
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);
}

/**
 * Get platform-specific modifier key label
 */
export function getModifierKeyLabel(): string {
  // Check if macOS
  const isMac = typeof navigator !== "undefined" && /Mac|iPod|iPhone|iPad/.test(navigator.platform);
  return isMac ? "⌘" : "Ctrl";
}

/**
 * Format a keyboard shortcut for display
 */
export function formatShortcut(key: string): string {
  return `${getModifierKeyLabel()}+${key}`;
}
