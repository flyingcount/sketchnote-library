"use client";

import { useEffect } from "react";
import { startAppUpdate } from "@/lib/app-update";
import { startLiveBuildWatch } from "@/lib/live-build";
import { UpdateBanner } from "./update-banner";

export function ServiceWorkerRegister() {
  useEffect(() => {
    startLiveBuildWatch();
    startAppUpdate();
  }, []);
  return <UpdateBanner />;
}
