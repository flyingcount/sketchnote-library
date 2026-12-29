import { afterEach, describe, expect, it } from "vitest";
import { runningBuildInfo } from "./build-info";
import { dismissNewerBuild, getNewerBuildAvailable, refreshLiveBuildStatus, resetLiveBuildForTests } from "./live-build";

afterEach(() => {
  resetLiveBuildForTests();
});

describe("refreshLiveBuildStatus", () => {
  it("marks a newer live build as available", async () => {
    const running = runningBuildInfo();
    const live = {
      ...running,
      commit: running.commit === "fffffff" ? "eeeeeee" : "fffffff",
      builtAt: new Date((Number.isFinite(Date.parse(running.builtAt)) ? Date.parse(running.builtAt) : Date.now()) + 60_000).toISOString(),
    };
    await expect(refreshLiveBuildStatus(async () => live)).resolves.toBe(true);
    expect(getNewerBuildAvailable()).toBe(true);
  });

  it("stays quiet when the live build matches this copy", async () => {
    await expect(refreshLiveBuildStatus(async () => runningBuildInfo())).resolves.toBe(false);
    expect(getNewerBuildAvailable()).toBe(false);
  });

  it("lets the user dismiss the newer-build notice", async () => {
    const running = runningBuildInfo();
    await refreshLiveBuildStatus(async () => ({
      ...running,
      commit: "fffffff",
      builtAt: new Date((Number.isFinite(Date.parse(running.builtAt)) ? Date.parse(running.builtAt) : Date.now()) + 60_000).toISOString(),
    }));
    dismissNewerBuild();
    expect(getNewerBuildAvailable()).toBe(false);
  });
});
