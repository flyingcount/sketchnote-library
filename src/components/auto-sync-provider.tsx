"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useAutoSync, type AutoSyncSnapshot } from "./use-auto-sync";
import type { OneDriveSyncSummary } from "@/lib/onedrive-sync";

export interface AutoSyncContextValue extends AutoSyncSnapshot {
  dialogOpen: boolean;
  openDialog: () => void;
  closeDialog: () => void;
  requestManualSync: (onProgress?: (status: string) => void) => Promise<OneDriveSyncSummary>;
  refreshConnection: () => void;
  setAutoSyncEnabled: (enabled: boolean) => void;
}

const AutoSyncContext = createContext<AutoSyncContextValue | null>(null);

export function AutoSyncProvider({ children }: { children: ReactNode }) {
  const sync = useAutoSync();
  const [dialogOpen, setDialogOpen] = useState(false);
  const openDialog = useCallback(() => setDialogOpen(true), []);
  const closeDialog = useCallback(() => setDialogOpen(false), []);

  const value = useMemo<AutoSyncContextValue>(
    () => ({
      ...sync,
      dialogOpen,
      openDialog,
      closeDialog,
    }),
    [sync, dialogOpen, openDialog, closeDialog],
  );

  return <AutoSyncContext.Provider value={value}>{children}</AutoSyncContext.Provider>;
}

export function useAutoSyncContext(): AutoSyncContextValue {
  const ctx = useContext(AutoSyncContext);
  if (!ctx) {
    throw new Error("useAutoSyncContext must be used within AutoSyncProvider.");
  }
  return ctx;
}

/** Safe for components that may render before the provider in tests. */
export function useOptionalAutoSyncContext(): AutoSyncContextValue | null {
  return useContext(AutoSyncContext);
}
