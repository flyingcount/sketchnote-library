import { handleGenerateStatus } from "@/lib/generate-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handleGenerateStatus(request);
}
