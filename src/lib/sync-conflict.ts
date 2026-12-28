/** Shared copy when a save would overwrite a newer OneDrive pull. */
export const STALE_EDIT_MESSAGE =
  "This item was updated from OneDrive. Close this dialog and open it again to see the latest details.";

export function isStaleEdit(openedUpdatedAt: string, latestUpdatedAt: string | undefined): boolean {
  return Boolean(latestUpdatedAt && latestUpdatedAt !== openedUpdatedAt);
}
