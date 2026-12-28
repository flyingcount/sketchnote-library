"use client";

import Link from "next/link";
import { NotebookPen, Shapes } from "lucide-react";

/** Top navigation between the Library and the Icon Palette. */
export function SectionNav({ current }: { current: "library" | "palette" }) {
  const item = (active: boolean) =>
    `tap flex items-center gap-1.5 rounded-xl px-3 text-sm font-medium ${active ? "bg-[#f7f2e7] text-header" : "text-[#f7f2e7] hover:bg-header-soft"}`;
  return (
    <nav aria-label="Sections" className="flex items-center gap-1 rounded-2xl bg-header-soft/60 p-1">
      <Link href="/" className={item(current === "library")} aria-current={current === "library" ? "page" : undefined} data-testid="nav-library">
        <NotebookPen aria-hidden className="h-4 w-4" /> Library
      </Link>
      <Link href="/palette" className={item(current === "palette")} aria-current={current === "palette" ? "page" : undefined} data-testid="nav-palette">
        <Shapes aria-hidden className="h-4 w-4" /> <span>Icon Palette</span>
      </Link>
    </nav>
  );
}
