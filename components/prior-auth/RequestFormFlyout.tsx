"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/utils/cn";

interface RequestFormFlyoutProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Fly-out panel that holds the request form, opened from the sidebar rail's
 * "New Request" item.
 *
 * Desktop: slides out from the rail's right edge. Its left edge follows the
 * rail through --rail-w (set by AppSidebar: 76px collapsed, 256px pinned), so
 * it never covers the rail. It stacks above the app content and the rail's
 * own scrim but below the rail itself, so hovering the rail still expands it
 * over the panel.
 *
 * Phone/tablet: full width under the top bar.
 *
 * It stays mounted while closed (inert, off-screen) so react-select and the
 * accordions keep their state between openings.
 */
export function RequestFormFlyout({ open, onClose, children }: RequestFormFlyoutProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  // Escape closes; focus moves into the panel when it opens.
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <>
      {/* Scrim over the app content; clicking it closes the panel. */}
      <div
        aria-hidden
        data-testid="request-flyout-scrim"
        onClick={onClose}
        className={cn(
          "fixed top-16 bottom-0 right-0 left-0 md:left-[var(--rail-w,76px)] z-[24]",
          "bg-[rgba(20,28,48,0.13)] transition-opacity duration-200 motion-reduce:transition-none",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      <div
        ref={panelRef}
        id="request-form-flyout"
        role="dialog"
        aria-modal="false"
        aria-label="Request form"
        tabIndex={-1}
        inert={!open}
        aria-hidden={!open}
        data-state={open ? "open" : "closed"}
        className={cn(
          "fixed top-16 bottom-0 left-0 md:left-[var(--rail-w,76px)] z-[25]",
          "w-full md:w-[640px] flex flex-col bg-card border-r border-border outline-none",
          "shadow-[22px_0_50px_-26px_rgba(20,30,60,0.3)]",
          "transition-[transform,visibility] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none",
          open ? "visible translate-x-0" : "invisible -translate-x-full",
        )}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close request form"
          className="absolute top-4 right-4 z-10 grid place-items-center w-8 h-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
        >
          <X size={18} strokeWidth={1.7} />
        </button>
        {children}
      </div>
    </>
  );
}
