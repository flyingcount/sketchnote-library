"use client";

import Link from "next/link";
import { Dumbbell, NotebookPen, Printer, Shapes, Sparkles } from "lucide-react";
import { AboutButton } from "./about-dialog";

/** Top navigation between Library, Icon Palette, Printable Cheat-sheets, Practice, and Generate. */
export function SectionNav({ current }: { current: "library" | "palette" | "cheatsheet" | "practice" | "generate" }) {
  const item = (active: boolean) =>
    `tap flex items-center gap-1.5 rounded-xl px-2.5 sm:px-3 text-sm font-medium whitespace-nowrap ${
      active ? "bg-[#f7f2e7] text-header" : "text-[#f7f2e7] hover:bg-header-soft"
    }`;
  return (
    <nav aria-label="Sections" className="flex flex-wrap items-center gap-1 rounded-2xl bg-header-soft/60 p-1">
      <Link href="/" className={item(current === "library")} aria-current={current === "library" ? "page" : undefined} data-testid="nav-library">
        <NotebookPen aria-hidden className="h-4 w-4 shrink-0" />
        <span>Library</span>
      </Link>
      <Link href="/palette" className={item(current === "palette")} aria-current={current === "palette" ? "page" : undefined} data-testid="nav-palette">
        <Shapes aria-hidden className="h-4 w-4 shrink-0" />
        <span>Palette</span>
      </Link>
      <Link href="/cheatsheet" className={item(current === "cheatsheet")} aria-current={current === "cheatsheet" ? "page" : undefined} data-testid="nav-cheatsheet">
        <Printer aria-hidden className="h-4 w-4 shrink-0" />
        <span>Cheat-sheets</span>
      </Link>
      <Link href="/practice" className={item(current === "practice")} aria-current={current === "practice" ? "page" : undefined} data-testid="nav-practice">
        <Dumbbell aria-hidden className="h-4 w-4 shrink-0" />
        <span>Practice</span>
      </Link>
      <Link href="/generate" className={item(current === "generate")} aria-current={current === "generate" ? "page" : undefined} data-testid="nav-generate">
        <Sparkles aria-hidden className="h-4 w-4 shrink-0" />
        <span>Generate</span>
      </Link>
      <AboutButton className={item(false)} />
    </nav>
  );
}
