import { Suspense } from "react";
import { CheatSheetApp } from "@/components/cheatsheet-app";

export const metadata = {
  title: "Printable Cheat-sheets · Sketchnote Library",
};

export default function CheatSheetPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-ink-soft">Loading cheat-sheet builder…</div>}>
      <CheatSheetApp />
    </Suspense>
  );
}
