import { createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import type {
  ActiveWindowInfo,
  AgentInfo,
  ApprovalRequest,
  CustomCard,
  DeckPageConfig,
  HudOverlay,
  MediaTrack,
  SpotifyDevice,
  TelemetrySnapshot,
} from "../types.js";
import { LucideIconCache } from "./icons.js";
import { hitTestKeySlot, renderPageGrid } from "./grid.js";
import { ArtworkCache, CANVAS_H, CANVAS_W } from "./ui.js";

export interface RenderInput {
  page: DeckPageConfig;
  pageLocked: boolean;
  brightness: number;
  hapticsEnabled: boolean;
  spotifyConnected: boolean;
  serverPort: number;
  activeWindow: ActiveWindowInfo;
  media: MediaTrack;
  spotifyDevices: SpotifyDevice[];
  telemetry: TelemetrySnapshot;
  agents: AgentInfo[];
  pendingApproval: ApprovalRequest | null;
  customCard: CustomCard | null;
  hud: HudOverlay | null;
}

export class DeckRenderer {
  private canvas = createCanvas(CANVAS_W, CANVAS_H);
  private ctx: SKRSContext2D = this.canvas.getContext("2d");
  private artworkCache = new ArtworkCache();
  public readonly icons = new LucideIconCache();
  private tick = 0;

  public async warmupIcons(): Promise<void> {
    await this.icons.preload([
      ["play", "#052E16"],
      ["pause", "#052E16"],
      ["skip-back", "#F8FAFC"],
      ["skip-forward", "#F8FAFC"],
      ["music", "#1DB954"],
      ["speaker", "#4ADE80"],
      ["monitor", "#E2E8F0"],
      ["smartphone", "#E2E8F0"],
      ["heart", "#CBD5E1"],
      ["heart", "#4ADE80", true],
      ["shuffle", "#94A3B8"],
      ["repeat", "#94A3B8"],
      ["rotate-ccw", "#F8FAFC"],
      ["rotate-cw", "#F8FAFC"],
      ["home", "#64748B"],
      ["arrow-left", "#94A3B8"],
      ["refresh-cw", "#38BDF8"],
      ["sliders-vertical", "#4ADE80"],
      ["disc-3", "#1DB954"],
      ["bot", "#C084FC"],
      ["bot", "#38BDF8"],
      ["bot", "#334155"],
      ["sparkles", "#A855F7"],
      ["bell-ring", "#F59E0B"],
      ["shield-alert", "#FBBF24"],
      ["trash-2", "#F87171"],
      ["plug-zap", "#C4B5FD"],
      ["volume-2", "#38BDF8"],
      ["volume-1", "#38BDF8"],
      ["volume-x", "#FCA5A5"],
      ["sun", "#FBBF24"],
      ["sun-dim", "#FBBF24"],
      ["lock", "#FBBF24"],
      ["unlock", "#34D399"],
      ["vibrate", "#C084FC"],
      ["clock", "#E2E8F0"],
      ["app-window", "#93C5FD"],
      ["check", "#022C22"],
      ["x", "#FCA5A5"],
    ]);
  }

  public render(input: RenderInput): {
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
  } {
    this.tick++;
    this.ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    renderPageGrid(this.ctx, this.icons, this.artworkCache, {
      ...input,
      tick: this.tick,
    });

    const imageData = this.ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
    return {
      rgba: imageData.data,
      width: CANVAS_W,
      height: CANVAS_H,
    };
  }

  public toPngBase64(): string {
    return this.canvas.toBuffer("image/png").toString("base64");
  }

  public hitTestSlot(x: number, y: number): number | null {
    return hitTestKeySlot(x, y);
  }
}
