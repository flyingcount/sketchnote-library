/**
 * Browser Content-Security-Policy for Sketchnote Library.
 *
 * Graph `/content` downloads return a 302 to a pre-authenticated OneDrive or
 * SharePoint host. Large uploads PUT to an upload-session URL on the same
 * family of hosts. Those redirects are fetch/connect traffic, so they must be
 * listed in connect-src. The library displays files from blob: URLs, not from
 * those download hosts, so img-src stays same-origin.
 */

export const ONEDRIVE_CONTENT_HOSTS = [
  "https://*.sharepoint.com",
  "https://*.1drv.com",
  "https://*.files.1drv.com",
  "https://*.livefilestore.com",
  "https://onedrive.live.com",
  "https://api.onedrive.com",
  "https://*.onedrive.com",
  "https://*.microsoftpersonalcontent.com",
  "https://*.dms.live.com",
  "https://*.storage.live.com",
] as const;

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  [
    "connect-src 'self'",
    "https://login.microsoftonline.com",
    "https://login.live.com",
    "https://graph.microsoft.com",
    ...ONEDRIVE_CONTENT_HOSTS,
  ].join(" "),
  "worker-src 'self' blob:",
  "frame-src 'self' https://login.microsoftonline.com https://login.live.com",
  "form-action 'self' https://login.microsoftonline.com https://login.live.com",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
].join("; ");
