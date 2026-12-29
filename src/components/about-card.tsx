"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { formatBuildDateTime, runningBuildInfo } from "@/lib/build-info";
import { checkForAppUpdates } from "@/lib/update-check";

export function AboutCard() {
  const info = runningBuildInfo();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const onCheck = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await checkForAppUpdates();
      if (result.status === "latest" || result.status === "offline" || result.status === "error") {
        setMessage(result.message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      id="about-card"
      data-testid="about-card"
      className="no-print mx-auto mt-8 w-full max-w-7xl rounded-2xl border border-line bg-card p-5 shadow-sm"
    >
      <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
        <Info aria-hidden className="h-5 w-5 text-accent" />
        About
      </h2>
      <p className="mt-1 text-sm text-ink-soft">See which version this device is running, and check for a newer copy.</p>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-ink-soft">App</dt>
        <dd className="font-medium">{info.name}</dd>
        <dt className="text-ink-soft">Version</dt>
        <dd className="font-medium" data-testid="about-version">
          {info.version}
        </dd>
        <dt className="text-ink-soft">Built</dt>
        <dd className="font-medium" data-testid="about-built">
          {formatBuildDateTime(info.builtAt)}
        </dd>
        <dt className="text-ink-soft">Commit</dt>
        <dd className="font-mono text-sm font-medium" data-testid="about-commit">
          {info.commit}
        </dd>
      </dl>
      <button
        type="button"
        className="tap mt-4 rounded-xl border border-line bg-paper px-4 text-sm font-medium hover:bg-paper-deep disabled:opacity-60"
        disabled={busy}
        onClick={() => void onCheck()}
      >
        {busy ? "Checking…" : "Check for updates"}
      </button>
      {message ? (
        <p role="status" className="mt-3 text-sm text-ink-soft" data-testid="about-update-message">
          {message}
        </p>
      ) : null}
    </section>
  );
}
