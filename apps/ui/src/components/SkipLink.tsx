/**
 * Skip Navigation Link
 * Provides keyboard/screen reader users quick access to main content
 */

import { useCallback } from "react";

export function SkipLink() {
  const handleClick = useCallback((e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    const main = document.getElementById("main");
    if (main) {
      main.setAttribute("tabindex", "-1");
      main.focus();
      requestAnimationFrame(() => {
        main.removeAttribute("tabindex");
      });
    }
  }, []);

  return (
    <a
      href="#main"
      onClick={handleClick}
      className="skip-link"
    >
      Skip to main content
    </a>
  );
}
