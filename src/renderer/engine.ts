import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import type {
  ActiveWindowInfo,
  AgentInfo,
  ApprovalRequest,
  CustomCard,
  HudOverlay,
  MediaTrack,
  PageId,
  TelemetrySnapshot,
} from '../types.js';
import {
  ArtworkCache,
  CANVAS_H,
  CANVAS_W,
  fillRoundedRect,
  strokeRoundedRect,
  truncateText,
  type TouchZone,
} from './ui.js';
import { renderHomePage } from './pages/home.js';
import { renderSpotifyPage } from './pages/spotify.js';
import { renderAgentsPage } from './pages/agents.js';
import { renderTelemetryPage } from './pages/telemetry.js';
import { renderApprovalTakeover, renderCustomCardOverlay } from './pages/approval.js';

export interface RenderInput {
  activePage: PageId;
  pageLocked: boolean;
  brightness: number;
  spotifyConnected: boolean;
  serverPort: number;
  activeWindow: ActiveWindowInfo;
  media: MediaTrack;
  telemetry: TelemetrySnapshot;
  agents: AgentInfo[];
  pendingApproval: ApprovalRequest | null;
  customCard: CustomCard | null;
  hud: HudOverlay | null;
}

export class DeckRenderer {
  private canvas = createCanvas(CANVAS_W, CANVAS_H);
  private ctx: SKRSContext2D = this.canvas.getContext('2d');
  private artworkCache = new ArtworkCache();
  private zones: TouchZone[] = [];
  private tick = 0;

  public render(input: RenderInput): {
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
    zones: TouchZone[];
  } {
    this.tick++;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    let zones: TouchZone[];

    if (input.pendingApproval) {
      zones = renderApprovalTakeover(ctx, input.pendingApproval, this.tick);
    } else if (input.customCard) {
      zones = renderCustomCardOverlay(ctx, input.customCard);
    } else {
      switch (input.activePage) {
        case 'spotify':
          zones = renderSpotifyPage(
            ctx,
            {
              media: input.media,
              activeWindow: input.activeWindow,
              pageLocked: input.pageLocked,
              spotifyConnected: input.spotifyConnected,
              tick: this.tick,
            },
            this.artworkCache
          );
          break;
        case 'agents':
          zones = renderAgentsPage(ctx, {
            agents: input.agents,
            activeWindow: input.activeWindow,
            pageLocked: input.pageLocked,
            serverPort: input.serverPort,
            tick: this.tick,
          });
          break;
        case 'telemetry':
          zones = renderTelemetryPage(ctx, {
            telemetry: input.telemetry,
            activeWindow: input.activeWindow,
            pageLocked: input.pageLocked,
            brightness: input.brightness,
          });
          break;
        case 'home':
        default:
          zones = renderHomePage(
            ctx,
            {
              media: input.media,
              agents: input.agents,
              telemetry: input.telemetry,
              activeWindow: input.activeWindow,
              pageLocked: input.pageLocked,
              tick: this.tick,
            },
            this.artworkCache
          );
          break;
      }
    }

    if (input.hud && Date.now() < input.hud.expiresAt) {
      this.drawHudOverlay(ctx, input.hud);
    }

    this.zones = zones;
    const imageData = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
    return {
      rgba: imageData.data,
      width: CANVAS_W,
      height: CANVAS_H,
      zones,
    };
  }

  private drawHudOverlay(ctx: SKRSContext2D, hud: HudOverlay): void {
    const w = 240;
    const h = typeof hud.value === 'number' ? 68 : 54;
    const x = (CANVAS_W - w) / 2;
    const y = (CANVAS_H - h) / 2;

    fillRoundedRect(ctx, x, y, w, h, 14, 'rgba(9, 13, 24, 0.94)');
    strokeRoundedRect(ctx, x, y, w, h, 14, hud.accentColor, 2);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 15px "Segoe UI", sans-serif';
    ctx.fillText(truncateText(ctx, hud.title, w - 24), CANVAS_W / 2, y + 12);

    if (typeof hud.value === 'number') {
      const pct = Math.max(0, Math.min(100, hud.value));
      const barW = w - 40;
      fillRoundedRect(ctx, x + 20, y + 40, barW, 10, 5, 'rgba(255,255,255,0.16)');
      fillRoundedRect(ctx, x + 20, y + 40, Math.max(6, (barW * pct) / 100), 10, 5, hud.accentColor);
    } else if (hud.subtitle) {
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '12px "Segoe UI", sans-serif';
      ctx.fillText(truncateText(ctx, hud.subtitle, w - 24), CANVAS_W / 2, y + 32);
    }
  }

  public toPngBase64(): string {
    return this.canvas.toBuffer('image/png').toString('base64');
  }

  public hitTest(x: number, y: number): TouchZone | null {
    // Check in reverse order so top-most elements win
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) {
        return z;
      }
    }
    return null;
  }
}
