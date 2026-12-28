"use client";

import { useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";

function subscribe(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

export function OfflineIndicator() {
  const online = useOnline();
  if (online) return null;
  return (
    <span
      role="status"
      data-testid="offline-indicator"
      className="inline-flex items-center gap-1.5 rounded-full bg-amber-200 px-3 py-1 text-sm font-medium text-amber-950"
    >
      <WifiOff aria-hidden className="h-4 w-4" />
      Offline · your sketchnotes are still here
    </span>
  );
}
