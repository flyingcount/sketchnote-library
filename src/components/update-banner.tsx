"use client";

import { useSyncExternalStore } from "react";
import { applyAppUpdate, dismissUpdate, getUpdateReady, subscribeUpdateReady } from "@/lib/app-update";
import { dismissNewerBuild, getNewerBuildAvailable, subscribeNewerBuild } from "@/lib/live-build";

function useUpdateReady(): boolean {
  return useSyncExternalStore(subscribeUpdateReady, getUpdateReady, () => false);
}

function useNewerBuildAvailable(): boolean {
  return useSyncExternalStore(subscribeNewerBuild, getNewerBuildAvailable, () => false);
}

/** Banner shown when a newer copy is ready. It never reloads the page by itself. */
export function UpdateBanner() {
  const updateReady = useUpdateReady();
  const newerBuild = useNewerBuildAvailable();
  if (!updateReady && !newerBuild) return null;

  return (
    <div className="no-print pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4 pb-[env(safe-area-inset-bottom)]">
      <div
        role="status"
        data-testid="pwa-update"
        className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-line bg-card px-4 py-3 text-sm text-ink shadow-lg"
      >
        <span>A newer version is available — Reload</span>
        <button
          type="button"
          className="tap rounded-xl bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-dark"
          onClick={() => {
            void applyAppUpdate();
          }}
        >
          Reload
        </button>
        <button
          type="button"
          className="tap rounded-full px-2 text-ink-soft hover:bg-paper-deep"
          aria-label="Dismiss update notice"
          onClick={() => {
            dismissUpdate();
            dismissNewerBuild();
          }}
        >
          ×
        </button>
      </div>
    </div>
  );
}
