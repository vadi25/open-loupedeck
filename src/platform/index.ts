import type { PlatformBridge } from "./types.js";
import { WindowsPlatformBridge } from "./windows.js";
import { MacOSPlatformBridge } from "./macos.js";

export type { PlatformBridge, VolumeInfo } from "./types.js";

export function createPlatformBridge(): PlatformBridge {
  if (process.platform === "win32") {
    return new WindowsPlatformBridge();
  }
  if (process.platform === "darwin") {
    return new MacOSPlatformBridge();
  }
  return new MacOSPlatformBridge();
}
