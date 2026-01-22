import { create } from "zustand";
import { useEffect } from "react";

// ============================================
// Announcement Store
// ============================================

type AnnouncementPoliteness = "polite" | "assertive";

interface Announcement {
  id: string;
  message: string;
  politeness: AnnouncementPoliteness;
}

interface AnnouncerStore {
  announcements: Announcement[];
  announce: (message: string, politeness?: AnnouncementPoliteness) => void;
  clearAnnouncement: (id: string) => void;
}

export const useAnnouncerStore = create<AnnouncerStore>((set) => ({
  announcements: [],
  announce: (message, politeness = "polite") => {
    const id = Math.random().toString(36).substring(2, 9);
    set((state) => ({
      announcements: [...state.announcements, { id, message, politeness }],
    }));

    // Auto-clear after announcement is read
    setTimeout(() => {
      set((state) => ({
        announcements: state.announcements.filter((a) => a.id !== id),
      }));
    }, 1000);
  },
  clearAnnouncement: (id) => {
    set((state) => ({
      announcements: state.announcements.filter((a) => a.id !== id),
    }));
  },
}));

// ============================================
// Screen Reader Announcer Component
// ============================================

/**
 * Renders two live regions for screen reader announcements.
 * One for polite announcements, one for assertive.
 * Place this once at the app root.
 */
export function ScreenReaderAnnouncer() {
  const { announcements } = useAnnouncerStore();

  const politeMessages = announcements
    .filter((a) => a.politeness === "polite")
    .map((a) => a.message)
    .join(". ");

  const assertiveMessages = announcements
    .filter((a) => a.politeness === "assertive")
    .map((a) => a.message)
    .join(". ");

  return (
    <>
      {/* Polite live region - waits for user pause */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {politeMessages}
      </div>
      
      {/* Assertive live region - interrupts immediately */}
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="sr-only"
      >
        {assertiveMessages}
      </div>
    </>
  );
}

// ============================================
// Hook for easy announcements
// ============================================

export function useAnnounce() {
  const { announce } = useAnnouncerStore();

  return {
    /**
     * Polite announcement - waits for user pause
     * Use for loading states, non-urgent status updates
     */
    announce: (message: string) => announce(message, "polite"),
    
    /**
     * Assertive announcement - interrupts immediately  
     * Use for errors, important alerts
     */
    announceImmediate: (message: string) => announce(message, "assertive"),
    
    /**
     * Convenience methods for common patterns
     */
    loading: (action: string) => announce(`${action}. Please wait.`, "polite"),
    success: (message: string) => announce(`Success: ${message}`, "polite"),
    error: (message: string) => announce(`Error: ${message}`, "assertive"),
  };
}

// ============================================
// Hook to auto-announce state changes
// ============================================

export function useLoadingAnnouncement(
  isLoading: boolean,
  loadingMessage: string,
  successMessage?: string
) {
  const { loading, success } = useAnnounce();
  const prevLoadingRef = { current: false };

  useEffect(() => {
    if (isLoading && !prevLoadingRef.current) {
      loading(loadingMessage);
    } else if (!isLoading && prevLoadingRef.current && successMessage) {
      success(successMessage);
    }
    prevLoadingRef.current = isLoading;
  }, [isLoading, loadingMessage, successMessage, loading, success]);
}
