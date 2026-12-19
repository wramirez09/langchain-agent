"use client";

import { useState } from "react";
import { AppSidebar, type AppView } from "@/components/AppSidebar";
import { PriorAuthView } from "@/components/PriorAuthView";
import { FileExportView } from "@/components/FileExportView";
import { PriorAuthProvider } from "@/components/providers/PriorAuthProvider";
import { AppViewProvider } from "@/components/providers/AppViewContext";
import { cn } from "@/utils/cn";

export default function AgentsPage() {
  const [activeView, setActiveView] = useState<AppView>("auth");

  return (
    <PriorAuthProvider>
      <AppViewProvider value={setActiveView}>
        <div className="flex h-full">
          <AppSidebar activeView={activeView} onViewChange={setActiveView} />

          {/* Keep all views mounted, toggle visibility with CSS */}
          <main
            className={cn(
              "app-ground flex-1 overflow-hidden bg-background",
              activeView !== "auth" && "hidden",
            )}
          >
            <PriorAuthView />
          </main>

          <main
            className={cn(
              "app-ground flex-1 overflow-hidden bg-background",
              activeView !== "export" && "hidden",
            )}
          >
            <FileExportView />
          </main>
        </div>
      </AppViewProvider>
    </PriorAuthProvider>
  );
}
