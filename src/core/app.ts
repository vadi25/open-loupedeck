import { exec } from "node:child_process";
import { EventEmitter } from "node:events";
import { ConfigStore } from "../config/store.js";
import { LoupedeckDriver, type HapticPattern } from "../hardware/driver.js";
import {
  createPlatformBridge,
  type PlatformBridge,
} from "../platform/index.js";
import { DeckRenderer } from "../renderer/engine.js";
import { AgentManager } from "../services/agents.js";
import { ContextSwitchService } from "../services/context.js";
import { SpotifyMediaService } from "../services/spotify.js";
import { TelemetryService } from "../services/telemetry.js";
import type {
  DeckPageConfig,
  DeckSnapshot,
  HardwareEvent,
  HudOverlay,
  KeySlotConfig,
  OpenLoupeConfig,
  PageId,
} from "../types.js";

export class OpenLoupeApp extends EventEmitter {
  public readonly configStore = new ConfigStore();
  public readonly driver = new LoupedeckDriver();
  public readonly platform: PlatformBridge = createPlatformBridge();
  public readonly spotify: SpotifyMediaService;
  public readonly telemetry: TelemetryService;
  public readonly agents = new AgentManager();
  public readonly context: ContextSwitchService;
  public readonly renderer = new DeckRenderer();

  private activePage: PageId;
  private pageLocked = false;
  private hud: HudOverlay | null = null;
  private renderTimer: NodeJS.Timeout | null = null;
  private stateTimer: NodeJS.Timeout | null = null;
  private touchOrigin: { x: number; y: number; at: number } | null = null;
  private latestPngBase64 = "";
  private frameCounter = 0;

  constructor(public readonly serverPort = 3030) {
    super();
    const cfg = this.configStore.get();
    this.activePage = cfg.defaultPage || "home";
    this.spotify = new SpotifyMediaService(
      this.configStore,
      this.platform,
      serverPort,
    );
    this.telemetry = new TelemetryService(this.platform);
    this.context = new ContextSwitchService(this.configStore);

    this.driver.setHapticsEnabled(cfg.hapticsEnabled);
    this.renderer.icons.setOnLoaded(() => this.renderNow());
    this.wireEvents();
  }

  private wireEvents(): void {
    this.driver.on("event", (ev: HardwareEvent) => {
      void this.handleHardwareEvent(ev);
    });

    this.agents.on("change", () => {
      void this.syncLeds();
      this.renderNow();
      this.emitState();
    });

    this.agents.on("approval-requested", (req) => {
      void this.driver.vibrate("double");
      void this.syncLeds();
      this.renderNow();
      this.emitState();
      console.log(
        `[agents] Approval requested by ${req.agentName}: ${req.title}`,
      );
    });

    this.agents.on("agent-alert", ({ agent, kind }) => {
      if (kind === "waiting") {
        void this.driver.vibrate("double");
        this.showHud({
          kind: "agent-alert",
          title: agent.name,
          subtitle: "Waiting",
          accentColor: "#F59E0B",
          durationMs: 2400,
        });
      } else if (kind === "done") {
        void this.driver.vibrate("short");
        this.showHud({
          kind: "agent-alert",
          title: agent.name,
          subtitle: "Done!",
          accentColor: "#10B981",
          durationMs: 2000,
        });
      } else if (kind === "error") {
        void this.driver.vibrate("buzz");
        this.showHud({
          kind: "agent-alert",
          title: agent.name,
          subtitle: "Error",
          accentColor: "#EF4444",
          durationMs: 2400,
        });
      }
    });
  }

  public async start(): Promise<void> {
    await this.renderer.warmupIcons();
    await this.platform.start();
    this.spotify.start();
    this.telemetry.start();
    this.agents.start();
    await this.driver.start();

    const cfg = this.configStore.get();
    await this.driver.setBrightness(cfg.brightness);
    await this.syncLeds();

    this.renderNow();
    this.renderTimer = setInterval(() => {
      this.checkAutoSwitch();
      this.renderNow();
    }, 125);

    this.stateTimer = setInterval(() => {
      this.emitState();
    }, 1000);
  }

  public async stop(): Promise<void> {
    if (this.renderTimer) clearInterval(this.renderTimer);
    if (this.stateTimer) clearInterval(this.stateTimer);
    this.spotify.stop();
    this.telemetry.stop();
    this.agents.stop();
    await this.platform.stop();
    await this.driver.stop();
  }

  private getCurrentPageConfig(): DeckPageConfig {
    const pages = this.configStore.get().pages;
    return pages.find((p) => p.id === this.activePage) ?? pages[0];
  }

  private checkAutoSwitch(): void {
    if (this.pageLocked) return;
    if (this.agents.getPendingApproval()) return;
    const activeWin = this.platform.getActiveWindow();
    const match = this.context.evaluate(activeWin);
    if (
      match &&
      match.page !== this.activePage &&
      this.configStore.getPage(match.page)
    ) {
      this.activePage = match.page;
      void this.syncLeds(match.ledColor);
      this.emitState();
    }
  }

  public renderNow(): void {
    const cfg = this.configStore.get();
    const page = this.getCurrentPageConfig();
    const frame = this.renderer.render({
      page,
      pageLocked: this.pageLocked,
      brightness: cfg.brightness,
      hapticsEnabled: cfg.hapticsEnabled,
      spotifyConnected: this.spotify.isSpotifyConnected(),
      serverPort: this.serverPort,
      activeWindow: this.platform.getActiveWindow(),
      media: this.spotify.getTrack(),
      spotifyDevices: this.spotify.getDevices(),
      telemetry: this.telemetry.getSnapshot(),
      agents: this.agents.getAgents(),
      pendingApproval: this.agents.getPendingApproval(),
      customCard: this.agents.getCustomCard(),
      hud: this.hud,
    });

    this.driver.pushFrameRGBA(frame.rgba, frame.width, frame.height);

    this.frameCounter++;
    if (this.listenerCount("frame") > 0 && this.frameCounter % 2 === 0) {
      this.latestPngBase64 = this.renderer.toPngBase64();
      this.emit("frame", this.latestPngBase64);
    }
  }

  public getLatestPngBase64(): string {
    if (!this.latestPngBase64) {
      this.latestPngBase64 = this.renderer.toPngBase64();
    }
    return this.latestPngBase64;
  }

  public getSnapshot(): DeckSnapshot {
    const cfg = this.configStore.get();
    const { spotifyTokens: _omit, ...safeCfg } = cfg;
    return {
      device: this.driver.getInfo(),
      activePage: this.activePage,
      pageLocked: this.pageLocked,
      brightness: cfg.brightness,
      hapticsEnabled: cfg.hapticsEnabled,
      autoSwitchEnabled: cfg.autoSwitchEnabled,
      activeWindow: this.platform.getActiveWindow(),
      media: this.spotify.getTrack(),
      spotifyDevices: this.spotify.getDevices(),
      telemetry: this.telemetry.getSnapshot(),
      agents: this.agents.getAgents(),
      pendingApproval: this.agents.getPendingApproval(),
      customCard: this.agents.getCustomCard(),
      ledColors: this.driver.getLedColors(),
      pages: cfg.pages,
      config: {
        ...safeCfg,
        spotifyConnected: this.spotify.isSpotifyConnected(),
      },
      platform: process.platform,
      serverPort: this.serverPort,
    };
  }

  public emitState(): void {
    this.emit("state", this.getSnapshot());
  }

  public showHud(opts: {
    kind: HudOverlay["kind"];
    title: string;
    subtitle?: string;
    value?: number;
    accentColor: string;
    durationMs?: number;
  }): void {
    this.hud = {
      kind: opts.kind,
      title: opts.title,
      subtitle: opts.subtitle,
      value: opts.value,
      accentColor: opts.accentColor,
      expiresAt: Date.now() + (opts.durationMs ?? 1300),
    };
    this.renderNow();
  }

  public async setPage(page: PageId): Promise<void> {
    if (!this.configStore.getPage(page)) return;
    this.activePage = page;
    this.agents.clearCustomCard();
    if (page === "devices" || page === "spotify") {
      void this.spotify.refreshDevices();
    }
    await this.syncLeds();
    this.renderNow();
    this.emitState();
  }

  public async cyclePage(delta: number): Promise<void> {
    const pages = this.configStore
      .get()
      .pages.filter((p) => p.id !== "devices");
    if (pages.length === 0) return;
    const idx = Math.max(
      0,
      pages.findIndex((p) => p.id === this.activePage),
    );
    const next = pages[(idx + delta + pages.length) % pages.length];
    await this.setPage(next.id);
  }

  public async setBrightness(value: number): Promise<number> {
    const clamped = Math.max(0.1, Math.min(1, Math.round(value * 20) / 20));
    this.configStore.update({ brightness: clamped });
    await this.driver.setBrightness(clamped);
    this.showHud({
      kind: "brightness",
      title: `${Math.round(clamped * 100)}%`,
      subtitle: "Brightness",
      value: Math.round(clamped * 100),
      accentColor: "#F59E0B",
      durationMs: 1100,
    });
    this.emitState();
    return clamped;
  }

  public async setButtonLed(id: string | number, color: string): Promise<void> {
    await this.driver.setButtonColor(id, color);
    this.emitState();
  }

  public async vibrate(pattern: HapticPattern = "short"): Promise<void> {
    await this.driver.vibrate(pattern);
  }

  // ---- Layout editing methods (used by Studio & MCP!) ----
  public setKeySlot(
    pageId: PageId,
    slot: number,
    keyCfg: KeySlotConfig,
  ): DeckPageConfig | null {
    const updated = this.configStore.setKey(pageId, slot, keyCfg);
    if (updated) {
      this.renderNow();
      this.emitState();
    }
    return updated;
  }

  public swapKeySlots(
    pageId: PageId,
    fromSlot: number,
    toSlot: number,
  ): DeckPageConfig | null {
    const updated = this.configStore.swapKeys(pageId, fromSlot, toSlot);
    if (updated) {
      this.renderNow();
      this.emitState();
    }
    return updated;
  }

  public upsertPage(input: {
    id: string;
    name: string;
    ledColor?: string;
    dial2Mode?: "brightness" | "spotify-volume";
    keys?: KeySlotConfig[];
  }): DeckPageConfig {
    const page = this.configStore.upsertPage(input);
    this.renderNow();
    this.emitState();
    return page;
  }

  public removePage(pageId: PageId): boolean {
    const ok = this.configStore.removePage(pageId);
    if (ok) {
      if (this.activePage === pageId) this.activePage = "home";
      this.renderNow();
      this.emitState();
    }
    return ok;
  }

  public resetPages(): DeckPageConfig[] {
    const pages = this.configStore.resetPages();
    this.activePage = "home";
    this.renderNow();
    this.emitState();
    return pages;
  }

  public updateConfig(patch: Partial<OpenLoupeConfig>): OpenLoupeConfig {
    const updated = this.configStore.update(patch);
    this.driver.setHapticsEnabled(updated.hapticsEnabled);
    if (typeof patch.brightness === "number") {
      void this.driver.setBrightness(updated.brightness);
    }
    this.context.resetLastMatch();
    this.renderNow();
    this.emitState();
    return updated;
  }

  private async syncLeds(overrideAccent?: string): Promise<void> {
    const pending = this.agents.getPendingApproval();
    if (pending) {
      await this.driver.setButtonColor("0", "#EF4444");
      await this.driver.setButtonColor("1", "#F59E0B");
      await this.driver.setButtonColor("2", "#F59E0B");
      await this.driver.setButtonColor("3", "#10B981");
      return;
    }

    const waiting = this.agents.getAgents().some((a) => a.status === "waiting");
    const pageColors: Record<string, string> = {
      "0": this.activePage === "home" ? overrideAccent || "#8B5CF6" : "#1E1B4B",
      "1":
        this.activePage === "spotify" || this.activePage === "devices"
          ? "#1DB954"
          : "#0B2E1A",
      "2": waiting
        ? "#F59E0B"
        : this.activePage === "agents"
          ? "#A855F7"
          : "#26143D",
      "3": this.activePage === "telemetry" ? "#06B6D4" : "#0C2B36",
    };
    for (const [id, color] of Object.entries(pageColors)) {
      await this.driver.setButtonColor(id, color);
    }
  }

  private async handleHardwareEvent(ev: HardwareEvent): Promise<void> {
    if (ev.type === "connect") {
      const cfg = this.configStore.get();
      await this.driver.setBrightness(cfg.brightness);
      await this.syncLeds();
      this.renderNow();
      this.emitState();
      return;
    }

    if (ev.type === "disconnect") {
      this.emitState();
      return;
    }

    if (ev.type === "rotate") {
      // Top dial (knobTL): ALWAYS Master Volume
      if (ev.id === "knobTL" || ev.id === "knobTR") {
        const nextVol = await this.platform.stepVolume(ev.delta * 3);
        void this.driver.vibrate("low");
        this.showHud({
          kind: "volume",
          title: `${nextVol.volume}%`,
          subtitle: nextVol.muted ? "MUTED" : "Master Vol",
          value: nextVol.volume,
          accentColor: nextVol.muted ? "#EF4444" : "#38BDF8",
          durationMs: 1100,
        });
        this.emitState();
        return;
      }

      // Lower dial (knobCL): Context-aware! Spotify Volume on Spotify/Devices pages, Brightness elsewhere
      if (ev.id === "knobCL" || ev.id === "knobCR") {
        const page = this.getCurrentPageConfig();
        void this.driver.vibrate("low");
        if (page.dial2Mode === "spotify-volume") {
          const nextSpot = await this.spotify.stepSpotifyVolume(ev.delta * 4);
          this.showHud({
            kind: "spotify-volume",
            title: `${nextSpot}%`,
            subtitle: this.spotify.getTrack().deviceName || "Spotify Vol",
            value: nextSpot,
            accentColor: "#1DB954",
            durationMs: 1100,
          });
          this.emitState();
        } else {
          const cur = this.configStore.get().brightness;
          await this.setBrightness(cur + ev.delta * 0.05);
        }
        return;
      }

      await this.cyclePage(ev.delta > 0 ? 1 : -1);
      return;
    }

    if (ev.type === "down") {
      void this.driver.vibrate("short");

      // Top dial press: Mute/Unmute on ALL menus
      if (ev.id === "knobTL") {
        const vol = await this.platform.toggleMute();
        this.showHud({
          kind: "volume",
          title: vol.muted ? "MUTED" : `${vol.volume}%`,
          subtitle: "Master Audio",
          value: vol.volume,
          accentColor: vol.muted ? "#EF4444" : "#38BDF8",
          durationMs: 1100,
        });
        this.emitState();
        return;
      }

      // Lower dial press: Play/Pause
      if (ev.id === "knobCL") {
        await this.spotify.playPause();
        this.showHud({
          kind: "toast",
          title: "Play / Pause",
          subtitle: this.spotify.getTrack().title || "Media",
          accentColor: "#1DB954",
          durationMs: 1000,
        });
        return;
      }

      if (this.agents.getPendingApproval()) {
        if (ev.id === "0") {
          this.agents.resolvePendingApproval("rejected");
          return;
        }
        if (ev.id === "3") {
          this.agents.resolvePendingApproval("approved");
          return;
        }
      }

      const btnMap: Record<string, PageId> = {
        "0": "home",
        "1": "spotify",
        "2": "agents",
        "3": "telemetry",
      };
      if (btnMap[ev.id]) {
        await this.setPage(btnMap[ev.id]);
      }
      return;
    }

    if (ev.type === "touchstart") {
      this.touchOrigin = { x: ev.x, y: ev.y, at: Date.now() };
      return;
    }

    if (ev.type === "touchend") {
      const origin = this.touchOrigin;
      this.touchOrigin = null;

      if (origin) {
        const dx = ev.x - origin.x;
        const dy = ev.y - origin.y;
        if (
          Math.abs(dx) > 85 &&
          Math.abs(dx) > Math.abs(dy) * 1.5 &&
          !this.agents.getPendingApproval()
        ) {
          void this.driver.vibrate("short");
          await this.cyclePage(dx < 0 ? 1 : -1);
          return;
        }
      }

      const tapX = origin ? origin.x : ev.x;
      const tapY = origin ? origin.y : ev.y;
      const slot = this.renderer.hitTestSlot(tapX, tapY);
      if (slot !== null) {
        await this.handleKeySlotPress(slot);
      }
    }
  }

  public async handleKeySlotPress(slot: number): Promise<void> {
    // 1. Approval modal takeover slots
    const pending = this.agents.getPendingApproval();
    if (pending) {
      if (slot === 10 || slot === 11) {
        void this.driver.vibrate("buzz");
        this.agents.resolvePendingApproval("rejected", pending.id);
      } else if (slot === 13 || slot === 14) {
        void this.driver.vibrate("medium");
        this.agents.resolvePendingApproval("approved", pending.id);
      } else if (slot === 7) {
        void this.driver.vibrate("short");
        await this.platform.focusApp(pending.agentName);
      }
      this.renderNow();
      this.emitState();
      return;
    }

    // 2. Custom MCP card dismiss
    if (this.agents.getCustomCard()) {
      void this.driver.vibrate("short");
      this.agents.clearCustomCard();
      this.renderNow();
      this.emitState();
      return;
    }

    const page = this.getCurrentPageConfig();
    const key = page.keys[slot];
    if (!key || key.kind === "empty") return;

    void this.driver.vibrate("short");

    switch (key.kind) {
      case "album-art":
      case "now-playing":
        if (key.params?.tapPage) {
          await this.setPage(key.params.tapPage);
        } else {
          await this.spotify.playPause();
        }
        break;
      case "media-progress":
        await this.spotify.playPause();
        break;
      case "media-playpause":
        await this.spotify.playPause();
        break;
      case "media-prev":
        await this.spotify.previous();
        break;
      case "media-next":
        await this.spotify.next();
        break;
      case "media-like": {
        const liked = await this.spotify.toggleLike();
        this.showHud({
          kind: "toast",
          title: liked === null ? "Link Spotify" : liked ? "Liked!" : "Unliked",
          subtitle: liked === null ? "in Studio" : "Library",
          accentColor: "#1DB954",
          durationMs: 1100,
        });
        break;
      }
      case "media-shuffle": {
        const on = await this.spotify.toggleShuffle();
        if (on !== null) {
          this.showHud({
            kind: "toast",
            title: on ? "Shuffle ON" : "Shuffle OFF",
            accentColor: "#1DB954",
            durationMs: 1000,
          });
        }
        break;
      }
      case "media-repeat": {
        const mode = await this.spotify.cycleRepeat();
        if (mode !== null) {
          this.showHud({
            kind: "toast",
            title: `Repeat ${mode.toUpperCase()}`,
            accentColor: "#1DB954",
            durationMs: 1000,
          });
        }
        break;
      }
      case "media-seek":
        await this.spotify.seekRelative(Number(key.params?.deltaSec ?? 15));
        break;
      case "spotify-device-active":
        await this.setPage("devices");
        break;
      case "spotify-devices-refresh": {
        const devs = await this.spotify.refreshDevices();
        this.showHud({
          kind: "toast",
          title: `${devs.length} Devices`,
          subtitle: "Refreshed",
          accentColor: "#1DB954",
          durationMs: 1100,
        });
        break;
      }
      case "spotify-device-slot": {
        const idx = Number(key.params?.index ?? 0);
        const dev = this.spotify.getDevices()[idx];
        if (dev) {
          const ok = await this.spotify.transferPlayback(dev.id);
          void this.driver.vibrate(ok ? "medium" : "buzz");
          this.showHud({
            kind: "toast",
            title: ok ? dev.name : "Failed",
            subtitle: ok ? "Playing here" : "Wake speaker",
            accentColor: ok ? "#1DB954" : "#EF4444",
            durationMs: 1500,
          });
        }
        break;
      }
      case "spotify-vol":
        this.showHud({
          kind: "spotify-volume",
          title: `${this.spotify.getTrack().spotifyVolume}%`,
          subtitle: "Use Lower Dial",
          value: this.spotify.getTrack().spotifyVolume,
          accentColor: "#1DB954",
          durationMs: 1100,
        });
        break;
      case "spotify-vol-step": {
        const next = await this.spotify.stepSpotifyVolume(
          Number(key.params?.delta ?? 10),
        );
        this.showHud({
          kind: "spotify-volume",
          title: `${next}%`,
          subtitle: "Spotify Vol",
          value: next,
          accentColor: "#1DB954",
          durationMs: 1100,
        });
        break;
      }
      case "agent-slot": {
        const idx = Number(key.params?.index ?? 0);
        const specificId = key.params?.agentId as string | undefined;
        const agent = specificId
          ? this.agents.getAgents().find((a) => a.id === specificId)
          : this.agents.getAgents()[idx];
        if (agent) {
          await this.platform.focusApp(agent.detail || agent.name);
          this.showHud({
            kind: "toast",
            title: agent.name,
            subtitle: agent.status.toUpperCase(),
            accentColor: "#A855F7",
            durationMs: 1200,
          });
        }
        break;
      }
      case "agents-summary":
        await this.setPage("agents");
        break;
      case "agents-clear":
        this.agents.clearCompleted();
        break;
      case "agents-test-approval": {
        const { decision } = this.agents.requestApproval({
          agentId: "demo-agent",
          agentName: "Claude Code",
          title: "Deploy Build?",
          description: "Run build & push v0.2",
          timeoutSec: 60,
        });
        void decision.then((res) => {
          this.showHud({
            kind: "toast",
            title: res === "approved" ? "Approved" : "Rejected",
            accentColor: res === "approved" ? "#10B981" : "#EF4444",
            durationMs: 1300,
          });
        });
        break;
      }
      case "telemetry-cpu":
      case "telemetry-ram":
      case "telemetry-gpu":
        if (this.activePage !== "telemetry") await this.setPage("telemetry");
        break;
      case "volume-mute": {
        const vol = await this.platform.toggleMute();
        this.showHud({
          kind: "volume",
          title: vol.muted ? "MUTED" : `${vol.volume}%`,
          subtitle: "Master Vol",
          value: vol.volume,
          accentColor: vol.muted ? "#EF4444" : "#38BDF8",
          durationMs: 1100,
        });
        break;
      }
      case "volume-step": {
        const vol = await this.platform.stepVolume(
          Number(key.params?.delta ?? 10),
        );
        this.showHud({
          kind: "volume",
          title: `${vol.volume}%`,
          subtitle: "Master Vol",
          value: vol.volume,
          accentColor: "#38BDF8",
          durationMs: 1100,
        });
        break;
      }
      case "brightness-step":
        await this.setBrightness(
          this.configStore.get().brightness + Number(key.params?.delta ?? 0.15),
        );
        break;
      case "auto-lock":
        this.pageLocked = !this.pageLocked;
        this.showHud({
          kind: "toast",
          title: this.pageLocked ? "Locked" : "Auto ON",
          accentColor: this.pageLocked ? "#F59E0B" : "#34D399",
          durationMs: 1100,
        });
        break;
      case "haptics-toggle": {
        const next = !this.configStore.get().hapticsEnabled;
        this.updateConfig({ hapticsEnabled: next });
        this.showHud({
          kind: "toast",
          title: next ? "Haptics ON" : "Haptics OFF",
          accentColor: "#C084FC",
          durationMs: 1000,
        });
        break;
      }
      case "nav-page":
        if (key.params?.page) await this.setPage(String(key.params.page));
        break;
      case "open-url": {
        const url = String(key.params?.url || "");
        if (url && /^https?:\/\//i.test(url)) {
          const cmd =
            process.platform === "win32"
              ? `start "" "${url}"`
              : process.platform === "darwin"
                ? `open "${url}"`
                : `xdg-open "${url}"`;
          exec(cmd);
          this.showHud({
            kind: "toast",
            title: key.label || "Opened",
            subtitle: "Browser",
            accentColor: "#38BDF8",
            durationMs: 1100,
          });
        }
        break;
      }
      case "run-command": {
        const command = String(key.params?.command || "");
        if (command) {
          exec(command, (err) => {
            if (err) console.warn("[run-command] error:", err.message);
          });
          this.showHud({
            kind: "toast",
            title: key.label || "Running",
            subtitle: "Command",
            accentColor: "#8B5CF6",
            durationMs: 1100,
          });
        }
        break;
      }
      case "webhook": {
        const url = String(key.params?.url || "");
        const method = String(key.params?.method || "POST").toUpperCase();
        if (url && /^https?:\/\//i.test(url)) {
          fetch(url, {
            method,
            headers: { "Content-Type": "application/json" },
            body:
              method !== "GET" && key.params?.body
                ? JSON.stringify(key.params.body)
                : undefined,
          }).catch(() => {});
          this.showHud({
            kind: "toast",
            title: key.label || "Sent",
            subtitle: "Webhook",
            accentColor: "#10B981",
            durationMs: 1100,
          });
        }
        break;
      }
    }

    this.renderNow();
    this.emitState();
  }
}
