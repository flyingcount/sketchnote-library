/** Plain Generate error copy shared by the browser and the Azure server routes. */

export const UNLOCK_FIRST_MESSAGE = "Unlock Generate with your passphrase.";
export const WRONG_PASSPHRASE_MESSAGE = "That passphrase did not match.";
export const AZURE_SETUP_MISSING_MESSAGE =
  "Azure Generate is not set up on this site yet. You can still use Gemini or Copilot.";
export const TEXT_TOO_LONG_MESSAGE = "This source is too long. Paste a shorter part, or split it.";
export const RATE_LIMIT_MESSAGE = "Generate is resting. Try again in a few minutes.";
export const AZURE_BUSY_MESSAGE = "The sketchnote model is busy. Try again shortly.";
export const AZURE_SETUP_WRONG_MESSAGE = "Generate could not reach the sketchnote model. Check the Vercel settings.";
export const MODEL_JSON_FAILED_MESSAGE = "The outline came back unreadable. Try again.";
export const OFFLINE_GENERATE_MESSAGE =
  "Gemini, Copilot, and Azure Generate need an internet connection. Your library still works offline.";
export const AZURE_PRIVACY_MESSAGE =
  "Azure Generate sends the source text and your Palette labels to this site’s server, then to your Azure OpenAI resource. The PDF file itself stays on this device. Azure OpenAI does not use those prompts to train the public OpenAI models.";
export const YOUTUBE_TRANSCRIPT_MISSING_MESSAGE =
  "YouTube did not give this site the transcript. Open the video in YouTube, tap the description, tap Show transcript, copy the words, and paste them into Paste the transcript. Or use Gemini with the link.";
export const YOUTUBE_TRANSCRIPT_STEPS =
  "YouTube did not give this site the transcript. On the phone: open the video in YouTube, tap the description, tap Show transcript, copy the transcript, and paste it into Paste the transcript. Then tap Generate outline again. Or tap Copy prompt for Gemini and use Gemini with the link.";
export const AZURE_JOB_TOO_LONG_MESSAGE =
  "This source is too long for one Azure Generate. Paste a shorter part, or split it.";
export const METHOD_NOT_ALLOWED_MESSAGE = "Use POST for this Generate action.";
export const BODY_TOO_LARGE_MESSAGE = "This Generate request is too large. Paste a shorter part, or split it.";
