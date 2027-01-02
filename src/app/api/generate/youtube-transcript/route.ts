import { handleGenerateYoutubeTranscript } from "@/lib/generate-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export function POST(request: Request) {
  return handleGenerateYoutubeTranscript(request);
}
