import os from 'node:os';
import si from 'systeminformation';
import type { PlatformBridge } from '../platform/types.js';
import type { TelemetrySnapshot } from '../types.js';

const HISTORY_LEN = 36;

export class TelemetryService {
  private timer: NodeJS.Timeout | null = null;
  private gpuCounter = 0;
  private snapshot: TelemetrySnapshot = {
    cpuPercent: 0,
    ramPercent: 0,
    ramUsedGb: 0,
    ramTotalGb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
    gpuPercent: null,
    gpuTempC: null,
    gpuName: null,
    cpuHistory: new Array(HISTORY_LEN).fill(0),
    ramHistory: new Array(HISTORY_LEN).fill(0),
    gpuHistory: new Array(HISTORY_LEN).fill(0),
    volume: 50,
    muted: false,
    spotifyAppVolume: null,
    uptimeSec: os.uptime(),
    updatedAt: Date.now(),
  };

  constructor(private readonly platform: PlatformBridge) {}

  public start(): void {
    void this.sample();
    this.timer = setInterval(() => {
      void this.sample();
    }, 2000);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async sample(): Promise<void> {
    try {
      const [load, mem] = await Promise.all([si.currentLoad(), si.mem()]);
      const cpu = Math.round(load.currentLoad || 0);
      const totalGb = mem.total / 1024 ** 3;
      const usedGb = (mem.active || mem.used) / 1024 ** 3;
      const ramPct = Math.round((usedGb / totalGb) * 100);

      let gpuPct = this.snapshot.gpuPercent;
      let gpuTemp = this.snapshot.gpuTempC;
      let gpuName = this.snapshot.gpuName;

      // Sample GPU every 3rd tick (~6s) to keep overhead ultra-low
      if (this.gpuCounter % 3 === 0) {
        try {
          const gfx = await si.graphics();
          const primary =
            gfx.controllers.find((c) => typeof c.utilizationGpu === 'number') ??
            gfx.controllers[0];
          if (primary) {
            gpuName = primary.model || primary.name || null;
            if (typeof primary.utilizationGpu === 'number') {
              gpuPct = Math.round(primary.utilizationGpu);
            }
            if (typeof primary.temperatureGpu === 'number') {
              gpuTemp = Math.round(primary.temperatureGpu);
            }
          }
        } catch {
          // GPU metrics unavailable on some hosts
        }
      }
      this.gpuCounter++;

      const vol = this.platform.getVolume();
      const cpuHistory = [...this.snapshot.cpuHistory.slice(1), cpu];
      const ramHistory = [...this.snapshot.ramHistory.slice(1), ramPct];
      const gpuHistory = [...this.snapshot.gpuHistory.slice(1), gpuPct ?? 0];

      this.snapshot = {
        cpuPercent: cpu,
        ramPercent: ramPct,
        ramUsedGb: Math.round(usedGb * 10) / 10,
        ramTotalGb: Math.round(totalGb * 10) / 10,
        gpuPercent: gpuPct,
        gpuTempC: gpuTemp,
        gpuName,
        cpuHistory,
        ramHistory,
        gpuHistory,
        volume: vol.volume,
        muted: vol.muted,
        spotifyAppVolume: this.platform.getSpotifyAppVolume(),
        uptimeSec: Math.floor(os.uptime()),
        updatedAt: Date.now(),
      };
    } catch {
      // ignore transient sampling error
    }
  }

  public getSnapshot(): TelemetrySnapshot {
    const vol = this.platform.getVolume();
    return {
      ...this.snapshot,
      volume: vol.volume,
      muted: vol.muted,
      spotifyAppVolume: this.platform.getSpotifyAppVolume(),
    };
  }
}
