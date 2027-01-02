import Link from "next/link";

export const metadata = { title: "How Generate works · Sketchnote Library" };

export default function GenerateHelpPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
      <p>
        <Link href="/generate" className="tap inline-flex items-center font-semibold text-accent underline">
          Back to Generate
        </Link>
      </p>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">How Generate works</h1>
      <p className="mt-3 text-ink-soft">
        Generate helps you plan a sketchnote. You still draw the real page on paper. Gemini and Copilot need no Azure
        setup. Azure Generate is optional and stays locked until you type your passphrase.
      </p>

      <h2 className="mt-6 text-xl font-semibold">Gemini or Copilot</h2>
      <ol className="mt-2 list-decimal space-y-2 pl-5">
        <li>Tap <strong>Generate</strong>.</li>
        <li>Tap <strong>Paste text</strong>, <strong>Article PDF</strong>, or <strong>YouTube</strong>.</li>
        <li>Tap <strong>Copy prompt for Gemini</strong> or <strong>Copy prompt for Copilot</strong>. Wait for <strong>Copied ✓</strong>.</li>
        <li>Tap <strong>Open Gemini</strong> or <strong>Open Copilot</strong>. Paste the prompt and send it.</li>
        <li>Copy the answer, come back, paste it into <strong>Paste the answer</strong>, and tap <strong>Read the outline</strong>.</li>
      </ol>
      <p className="mt-2 text-sm text-ink-soft">
        The source text and your Palette labels go to Google or Microsoft under your own signed-in account. Sketchnote
        Library does not receive that password.
      </p>

      <h2 className="mt-6 text-xl font-semibold">Azure Generate</h2>
      <ol className="mt-2 list-decimal space-y-2 pl-5">
        <li>Finish the Azure and Vercel setup in the README if you have not already.</li>
        <li>Tap <strong>Generate with Azure</strong>, type the passphrase, and tap <strong>Unlock</strong>.</li>
        <li>Choose pasted text, a PDF, or a YouTube link, then tap <strong>Generate outline</strong>.</li>
        <li>If YouTube does not give the transcript, open the video, tap <strong>Show transcript</strong>, copy it, and paste it into <strong>Paste the transcript</strong>.</li>
        <li>Tap <strong>Lock</strong> when this browser should ask for the passphrase again.</li>
      </ol>
      <p className="mt-2 text-sm text-ink-soft">
        A PDF stays on this device. Azure receives the extracted text, not the file. The Azure key stays in Vercel.
      </p>

      <h2 className="mt-6 text-xl font-semibold">After the outline</h2>
      <ol className="mt-2 list-decimal space-y-2 pl-5">
        <li>Read the suggested structure and drawing hint.</li>
        <li>Tap <strong>Radial</strong>, <strong>Linear flow</strong>, or <strong>Grid</strong> to change the layout.</li>
        <li>Drag boxes, edit words, and swap icons if you want.</li>
        <li>Tap <strong>Save to library</strong> to keep the page. OneDrive sync copies it, and the editable draft, to your other devices.</li>
        <li>Tap <strong>Draw on paper</strong> to print a light draft, or tap <strong>Reference view</strong> to prop the phone beside the paper.</li>
      </ol>

      <h2 className="mt-6 text-xl font-semibold">If something goes wrong</h2>
      <ul className="mt-2 list-disc space-y-2 pl-5">
        <li><strong>Sign in again:</strong> Microsoft’s OneDrive sign-in lasts about a day. Tap <strong>Sign in again</strong>. You do not need to disconnect first.</li>
        <li><strong>Failed to fetch:</strong> the phone lost the connection, or the site could not be reached. Check Wi-Fi, then try again. Your library still works offline.</li>
        <li><strong>Prompt pasted instead of the answer:</strong> Generate says the paste is the prompt. Copy Gemini’s or Copilot’s reply, not the prompt, and tap <strong>Read the outline</strong> again.</li>
        <li><strong>No transcript:</strong> YouTube often blocks the site. Paste the transcript yourself, or use Gemini with the link.</li>
        <li><strong>Blocked:</strong> if Generate says it is resting, wait a few minutes. The limit protects the Azure bill.</li>
      </ul>
    </main>
  );
}
