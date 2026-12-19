"use client";

import { createContext, useContext } from "react";
import type { AppView } from "@/components/AppSidebar";

/**
 * Switches the app shell's view (the sidebar's Requests / Export) from deep
 * in the tree: the report's Export PDF opens the existing Export view, which
 * previews the latest report as a PDF. Null outside a shell.
 */
const AppViewContext = createContext<((view: AppView) => void) | null>(null);

export const AppViewProvider = AppViewContext.Provider;

export function useShowAppView(): ((view: AppView) => void) | null {
  return useContext(AppViewContext);
}
