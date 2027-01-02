import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CONTENT_SECURITY_POLICY, ONEDRIVE_CONTENT_HOSTS } from "./content-security-policy";

const root = path.resolve(import.meta.dirname, "../..");

describe("Content-Security-Policy", () => {
  it("allows Graph login and the OneDrive download and upload hosts", () => {
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("https://graph.microsoft.com");
    expect(CONTENT_SECURITY_POLICY).toContain("https://login.microsoftonline.com");
    expect(CONTENT_SECURITY_POLICY).toContain("https://login.live.com");
    for (const host of [
      "https://*.sharepoint.com",
      "https://*.1drv.com",
      "https://*.files.1drv.com",
      "https://*.livefilestore.com",
      "https://onedrive.live.com",
      "https://api.onedrive.com",
      "https://*.microsoftpersonalcontent.com",
    ]) {
      expect(ONEDRIVE_CONTENT_HOSTS).toContain(host);
      expect(CONTENT_SECURITY_POLICY).toContain(host);
    }
  });

  it("keeps Azure OpenAI hosts off the browser and reuses one policy in next.config", () => {
    const config = readFileSync(path.join(root, "next.config.ts"), "utf8");
    expect(config).toContain("CONTENT_SECURITY_POLICY");
    expect(config).toContain('source: "/"');
    expect(config).toContain('source: "/:path*"');
    expect(CONTENT_SECURITY_POLICY).not.toContain("openai.azure.com");
    expect(CONTENT_SECURITY_POLICY).toContain("worker-src 'self' blob:");
    expect(CONTENT_SECURITY_POLICY).toContain("img-src 'self' data: blob:");
  });
});
