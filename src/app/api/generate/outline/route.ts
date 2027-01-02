import { handleGenerateOutline } from "@/lib/generate-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function POST(request: Request) {
  return handleGenerateOutline(request);
}
