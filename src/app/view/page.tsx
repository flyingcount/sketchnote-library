import { Suspense } from "react";
import { ViewerApp } from "@/components/viewer-app";

export const metadata = { title: "Sketchnote · Sketchnote Library" };

export default function ViewPage() {
  return (
    <Suspense fallback={<p className="p-6 text-ink-soft">Opening sketchnote…</p>}>
      <ViewerApp />
    </Suspense>
  );
}
