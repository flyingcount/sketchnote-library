import { handleGenerateUnlock } from "@/lib/generate-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return handleGenerateUnlock(request);
}
