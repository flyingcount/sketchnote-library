import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AutoSyncProvider } from "@/components/auto-sync-provider";
import { ServiceWorkerRegister } from "@/components/service-worker-register";

export const metadata: Metadata = {
  title: "Sketchnote Library",
  description: "A paper-and-scan sketchnote library and viewer that works offline on iPad, phone, and PC.",
  applicationName: "Sketchnote Library",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Sketchnotes",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#2f2a24",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        {/* Next.js writes the modern mobile-web-app-capable tag; older iPadOS reads the Apple one. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
      </head>
      <body className="antialiased">
        <AutoSyncProvider>{children}</AutoSyncProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
