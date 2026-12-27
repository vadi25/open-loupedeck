import { EventEmitter } from 'node:events';
import { ConfigStore } from '../config/store.js';
import { LoupedeckDriver, type HapticPattern } from '../hardware/driver.js';
import { createPlatformBridge, type PlatformBridge } from '../platform/index.js';
import { DeckRenderer } from '../renderer/engine.js';
import { PAGE_ACCENTS } from '../renderer/ui.js';
import { AgentManager } from '../services/agents.js';
import { ContextSwitchService } from '../services/context.js';
import { SpotifyMediaService } from '../services/spotify.js';
import { TelemetryService } from '../services/telemetry.js';
import type {
  DeckSnapshot,
  HardwareEvent,
  HudOverlay,
  OpenLoupeConfig,
  PageId,
} from '../types.js';

const PAGE_ORDER: PageId[] = ['home', 'spotify', 'agents', 'telemetry'];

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
  private latestPngBase64 = '';
  private frameCounter = 0;

  constructor(public readonly serverPort = 3030) {
    super();
    const cfg = this.configStore.get();
    this.activePage = cfg.defaultPage || 'home';
    this.spotify = new SpotifyMediaService(this.configStore, this.platform, serverPort);
    this.telemetry = new TelemetryService(this.platform);
    this.context = new ContextSwitchService(this.configStore);

    this.driver.setHapticsEnabled(cfg.hapticsEnabled);
    this.wireEvents();
  }

  private wireEvents(): void {
    this.driver.on('event', (ev: HardwareEvent) => {
      void this.handleHardwareEvent(ev);
    });

    this.agents.on('change', () => {
      void this.syncLeds();
      this.renderNow();
      this.emitState();
    });

    this.agents.on('approval-requested', (req) => {
      void this.driver.vibrate('double');
      void this.syncLeds();
      this.renderNow();
      this.emitState();
      console.log(`[agents] Approval requested by ${req.agentName}: ${req.title}`);
    });

    this.agents.on('agent-alert', ({ agent, kind }) => {
      if (kind === 'waiting') {
        void this.driver.vibrate('double');
        this.showHud({
          kind: 'agent-alert',
          title: `${agent.name} Waiting`,
          subtitle: agent.task,
          accentColor: '#F59E0B',
          durationMs: 2600,
        });
      } else if (kind === 'done') {
        void this.driver.vibrate('short');
        this.showHud({
          kind: 'agent-alert',
          title: `${agent.name} Done`,
          subtitle: agent.task,
          accentColor: '#10B981',
          durationMs: 2200,
        });
      } else if (kind === 'error') {
        void this.driver.vibrate('buzz');
        this.showHud({
          kind: 'agent-alert',
          title: `${agent.name} Error`,
          subtitle: agent.task,
          accentColor: '#EF4444',
          durationMs: 2600,
        });
      }
    });
  }

  public async start(): Promise<void> {
    await this.platform.start();
    this.spotify.start();
    this.telemetry.start();
    this.agents.start();
    await this.driver.start();

    const cfg = this.configStore.get();
    await this.driver.setBrightness(cfg.brightness);
    await this.syncLeds();

    // Render loop (~8 FPS smooth animations, progress bar, sparklines, pulse effects)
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

  private checkAutoSwitch(): void {
    if (this.pageLocked) return;
    if (this.agents.getPendingApproval()) return;
    const activeWin = this.platform.getActiveWindow();
    const match = this.context.evaluate(activeWin);
    if (match && match.page !== this.activePage) {
      this.activePage = match.page;
      void this.syncLeds(match.ledColor);
      this.emitState();
    }
  }

  public renderNow(): void {
    const cfg = this.configStore.get();
    const frame = this.renderer.render({
      activePage: this.activePage,
      pageLocked: this.pageLocked,
      brightness: cfg.brightness,
      spotifyConnected: this.spotify.isSpotifyConnected(),
      serverPort: this.serverPort,
      activeWindow: this.platform.getActiveWindow(),
      media: this.spotify.getTrack(),
      telemetry: this.telemetry.getSnapshot(),
      agents: this.agents.getAgents(),
      pendingApproval: this.agents.getPendingApproval(),
      customCard: this.agents.getCustomCard(),
      hud: this.hud,
    });

    this.driver.pushFrameRGBA(frame.rgba, frame.width, frame.height);

    // Encode PNG for Studio listeners (every 2nd tick or on direct state updates)
    this.frameCounter++;
    if (this.listenerCount('frame') > 0 && this.frameCounter % 2 === 0) {
      this.latestPngBase64 = this.renderer.toPngBase64();
      this.emit('frame', this.latestPngBase64);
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
      telemetry: this.telemetry.getSnapshot(),
      agents: this.agents.getAgents(),
      pendingApproval: this.agents.getPendingApproval(),
      customCard: this.agents.getCustomCard(),
      ledColors: this.driver.getLedColors(),
      config: {
        ...safeCfg,
        spotifyConnected: this.spotify.isSpotifyConnected(),
      },
      platform: process.platform,
      serverPort: this.serverPort,
    };
  }

  public emitState(): void {
    this.emit('state', this.getSnapshot());
  }

  public showHud(opts: {
    kind: HudOverlay['kind'];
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
      expiresAt: Date.now() + (opts.durationMs ?? 1500),
    };
    this.renderNow();
  }

  public async setPage(page: PageId): Promise<void> {
    if (!PAGE_ORDER.includes(page)) return;
    this.activePage = page;
    this.agents.clearCustomCard();
    await this.syncLeds();
    this.renderNow();
    this.emitState();
  }

  public async cyclePage(delta: number): Promise<void> {
    const idx = PAGE_ORDER.indexOf(this.activePage);
    const next = PAGE_ORDER[(idx + delta + PAGE_ORDER.length) % PAGE_ORDER.length];
    await this.setPage(next);
  }

  public async setBrightness(value: number): Promise<number> {
    const clamped = Math.max(0.1, Math.min(1, Math.round(value * 20) / 20));
    this.configStore.update({ brightness: clamped });
    await this.driver.setBrightness(clamped);
    this.showHud({
      kind: 'brightness',
      title: `Brightness ${Math.round(clamped * 100)}%`,
      value: Math.round(clamped * 100),
      accentColor: '#F59E0B',
      durationMs: 1200,
    });
    this.emitState();
    return clamped;
  }

  public async setButtonLed(id: string | number, color: string): Promise<void> {
    await this.driver.setButtonColor(id, color);
    this.emitState();
  }

  public async vibrate(pattern: HapticPattern = 'short'): Promise<void> {
    await this.driver.vibrate(pattern);
  }

  public updateConfig(patch: Partial<OpenLoupeConfig>): OpenLoupeConfig {
    const updated = this.configStore.update(patch);
    this.driver.setHapticsEnabled(updated.hapticsEnabled);
    if (typeof patch.brightness === 'number') {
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
      await this.driver.setButtonColor('0', '#EF4444'); // Reject
      await this.driver.setButtonColor('1', '#F59E0B');
      await this.driver.setButtonColor('2', '#F59E0B');
      await this.driver.setButtonColor('3', '#10B981'); // Approve
      return;
    }

    const waiting = this.agents.getAgents().some((a) => a.status === 'waiting');
    const pageColors: Record<string, string> = {
      '0': this.activePage === 'home' ? overrideAccent || PAGE_ACCENTS.home : '#1E1B4B',
      '1': this.activePage === 'spotify' ? '#1DB954' : '#0B2E1A',
      '2': waiting ? '#F59E0B' : this.activePage === 'agents' ? '#A855F7' : '#26143D',
      '3': this.activePage === 'telemetry' ? '#06B6D4' : '#0C2B36',
    };
    for (const [id, color] of Object.entries(pageColors)) {
      await this.driver.setButtonColor(id, color);
    }
  }

  private async handleHardwareEvent(ev: HardwareEvent): Promise<void> {
    if (ev.type === 'connect') {
      const cfg = this.configStore.get();
      await this.driver.setBrightness(cfg.brightness);
      await this.syncLeds();
      this.renderNow();
      this.emitState();
      return;
    }

    if (ev.type === 'disconnect') {
      this.emitState();
      return;
    }

    if (ev.type === 'rotate') {
      // Top dial (knobTL) -> Master Volume; Second dial (knobCL) -> Screen Brightness
      if (ev.id === 'knobTL' || ev.id === 'knobTR') {
        const nextVol = await this.platform.stepVolume(ev.delta * 3);
        void this.driver.vibrate('low');
        this.showHud({
          kind: 'volume',
          title: nextVol.muted ? 'Volume (Muted)' : `Volume ${nextVol.volume}%`,
          value: nextVol.volume,
          accentColor: nextVol.muted ? '#EF4444' : '#38BDF8',
          durationMs: 1200,
        });
        this.emitState();
      } else if (ev.id === 'knobCL' || ev.id === 'knobCR') {
        const cur = this.configStore.get().brightness;
        void this.driver.vibrate('low');
        await this.setBrightness(cur + ev.delta * 0.05);
      } else {
        await this.cyclePage(ev.delta > 0 ? 1 : -1);
      }
      return;
    }

    if (ev.type === 'down') {
      void this.driver.vibrate('short');

      // Dial press actions
      if (ev.id === 'knobTL') {
        const vol = await this.platform.toggleMute();
        this.showHud({
          kind: 'volume',
          title: vol.muted ? 'Audio Muted' : `Volume ${vol.volume}%`,
          value: vol.volume,
          accentColor: vol.muted ? '#EF4444' : '#38BDF8',
          durationMs: 1200,
        });
        this.emitState();
        return;
      }
      if (ev.id === 'knobCL') {
        await this.spotify.playPause();
        this.showHud({
          kind: 'toast',
          title: 'Play / Pause',
          subtitle: this.spotify.getTrack().title || 'Media',
          accentColor: '#1DB954',
          durationMs: 1100,
        });
        return;
      }

      // If an approval modal is up, button 0 = Reject, button 3 = Approve
      if (this.agents.getPendingApproval()) {
        if (ev.id === '0') {
          this.agents.resolvePendingApproval('rejected');
          return;
        }
        if (ev.id === '3') {
          this.agents.resolvePendingApproval('approved');
          return;
        }
      }

      // Physical RGB buttons map directly to pages 0..3
      const btnMap: Record<string, PageId> = {
        '0': 'home',
        '1': 'spotify',
        '2': 'agents',
        '3': 'telemetry',
      };
      if (btnMap[ev.id]) {
        await this.setPage(btnMap[ev.id]);
      }
      return;
    }

    if (ev.type === 'touchstart') {
      this.touchOrigin = { x: ev.x, y: ev.y, at: Date.now() };
      return;
    }

    if (ev.type === 'touchend') {
      const origin = this.touchOrigin;
      this.touchOrigin = null;

      if (origin) {
        const dx = ev.x - origin.x;
        const dy = ev.y - origin.y;
        // Horizontal swipe -> flip pages
        if (Math.abs(dx) > 75 && Math.abs(dx) > Math.abs(dy) * 1.4 && !this.agents.getPendingApproval()) {
          void this.driver.vibrate('short');
          await this.cyclePage(dx < 0 ? 1 : -1);
          return;
        }
      }

      const tapX = origin ? origin.x : ev.x;
      const tapY = origin ? origin.y : ev.y;
      const hit = this.renderer.hitTest(tapX, tapY);
      if (hit) {
        await this.executeTouchAction(hit.action, hit.payload);
      }
    }
  }

  private async executeTouchAction(action: string, payload?: any): Promise<void> {
    void this.driver.vibrate('short');

    switch (action) {
      case 'page':
        await this.setPage(payload as PageId);
        break;
      case 'toggle-lock':
        this.pageLocked = !this.pageLocked;
        this.showHud({
          kind: 'toast',
          title: this.pageLocked ? 'Page Locked' : 'Auto-Switch Active',
          subtitle: this.pageLocked ? 'Manual page mode' : 'Follows active app',
          accentColor: this.pageLocked ? '#F59E0B' : '#10B981',
          durationMs: 1200,
        });
        this.emitState();
        break;
      case 'media-playpause':
        await this.spotify.playPause();
        break;
      case 'media-next':
        await this.spotify.next();
        break;
      case 'media-prev':
        await this.spotify.previous();
        break;
      case 'media-like': {
        const liked = await this.spotify.toggleLike();
        if (liked !== null) {
          this.showHud({
            kind: 'toast',
            title: liked ? 'Saved to Liked Songs' : 'Removed from Liked',
            accentColor: '#1DB954',
            durationMs: 1200,
          });
        }
        break;
      }
      case 'toggle-mute': {
        const vol = await this.platform.toggleMute();
        this.showHud({
          kind: 'volume',
          title: vol.muted ? 'Muted' : `Volume ${vol.volume}%`,
          value: vol.volume,
          accentColor: vol.muted ? '#EF4444' : '#38BDF8',
          durationMs: 1100,
        });
        this.emitState();
        break;
      }
      case 'vol-up': {
        const vol = await this.platform.stepVolume(10);
        this.showHud({
          kind: 'volume',
          title: `Volume ${vol.volume}%`,
          value: vol.volume,
          accentColor: '#38BDF8',
          durationMs: 1100,
        });
        this.emitState();
        break;
      }
      case 'vol-down': {
        const vol = await this.platform.stepVolume(-10);
        this.showHud({
          kind: 'volume',
          title: `Volume ${vol.volume}%`,
          value: vol.volume,
          accentColor: '#38BDF8',
          durationMs: 1100,
        });
        this.emitState();
        break;
      }
      case 'bright-up':
        await this.setBrightness(this.configStore.get().brightness + 0.15);
        break;
      case 'bright-down':
        await this.setBrightness(this.configStore.get().brightness - 0.15);
        break;
      case 'clear-agents':
        this.agents.clearCompleted();
        break;
      case 'focus-agent': {
        const agent = this.agents.getAgents().find((a) => a.id === payload);
        if (agent) {
          await this.platform.focusApp(agent.detail || agent.name);
          this.showHud({
            kind: 'toast',
            title: agent.name,
            subtitle: agent.task,
            accentColor: '#8B5CF6',
            durationMs: 1400,
          });
        }
        break;
      }
      case 'demo-approval': {
        const { decision } = this.agents.requestApproval({
          agentId: 'demo-agent',
          agentName: 'Claude Code',
          title: 'Deploy Production Build?',
          description: 'Run npm run build && deploy v0.1.0 to production cluster',
          timeoutSec: 60,
        });
        void decision.then((res) => {
          this.showHud({
            kind: 'toast',
            title: res === 'approved' ? 'Approved!' : 'Rejected',
            subtitle: 'Decision sent to agent',
            accentColor: res === 'approved' ? '#10B981' : '#EF4444',
            durationMs: 1500,
          });
        });
        break;
      }
      case 'approval-approve':
        void this.driver.vibrate('medium');
        this.agents.resolvePendingApproval('approved', payload);
        break;
      case 'approval-reject':
        void this.driver.vibrate('buzz');
        this.agents.resolvePendingApproval('rejected', payload);
        break;
      case 'dismiss-card':
        this.agents.clearCustomCard();
        break;
    }

    this.renderNow();
    this.emitState();
  }
}
