"use client";

import Link from "next/link";
import { NotebookPen } from "lucide-react";
import { OfflineIndicator } from "./offline-indicator";
import { OneDriveHeaderControls } from "./onedrive-header-controls";

export function AppHeader({ children }: { children?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-30 bg-header text-[#f7f2e7] shadow-md pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="tap flex items-center gap-2.5 rounded-lg pr-2" aria-label="Sketchnote Library home">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-white shadow-inner">
            <NotebookPen aria-hidden className="h-5 w-5" />
          </span>
          <span className="text-lg font-semibold tracking-tight sm:text-xl">Sketchnote Library</span>
        </Link>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <OfflineIndicator />
          <OneDriveHeaderControls />
          {children}
        </div>
      </div>
    </header>
  );
}
