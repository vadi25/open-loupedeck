import type { SKRSContext2D } from "@napi-rs/canvas";
import type {
  ActiveWindowInfo,
  AgentInfo,
  ApprovalRequest,
  CustomCard,
  DeckPageConfig,
  HudOverlay,
  KeySlotConfig,
  MediaTrack,
  SpotifyDevice,
  TelemetrySnapshot,
} from "../types.js";
import type { LucideIconCache } from "./icons.js";
import {
  ArtworkCache,
  CANVAS_H,
  CANVAS_W,
  STATUS_COLORS,
  drawSparkline,
  fillRoundedRect,
  formatMs,
  hexWithAlpha,
  roundRectPath,
  strokeRoundedRect,
  truncateText,
  wrapText,
} from "./ui.js";

export const GRID_OFFSET_X = 15; // Loupedeck Live S visibleX = [15, 465]
export const KEY_SIZE = 90;
export const KEY_PAD = 4;
export const INNER_SIZE = KEY_SIZE - KEY_PAD * 2; // 82x82px safe tactile tile

export interface KeyRect {
  slot: number;
  col: number;
  row: number;
  x: number;
  y: number;
  ix: number;
  iy: number;
  iw: number;
  ih: number;
}

export function getKeyRect(slot: number): KeyRect {
  const col = slot % 5;
  const row = Math.floor(slot / 5);
  const x = GRID_OFFSET_X + col * KEY_SIZE;
  const y = row * KEY_SIZE;
  return {
    slot,
    col,
    row,
    x,
    y,
    ix: x + KEY_PAD,
    iy: y + KEY_PAD,
    iw: INNER_SIZE,
    ih: INNER_SIZE,
  };
}

export function hitTestKeySlot(x: number, y: number): number | null {
  if (
    x < GRID_OFFSET_X ||
    x >= GRID_OFFSET_X + 5 * KEY_SIZE ||
    y < 0 ||
    y >= 3 * KEY_SIZE
  ) {
    return null;
  }
  const col = Math.floor((x - GRID_OFFSET_X) / KEY_SIZE);
  const row = Math.floor(y / KEY_SIZE);
  const slot = row * 5 + col;
  return slot >= 0 && slot < 15 ? slot : null;
}

export interface GridRenderState {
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
  tick: number;
}

function drawTileShell(
  ctx: SKRSContext2D,
  r: KeyRect,
  opts: { bg?: string; border?: string; borderWidth?: number } = {},
): void {
  fillRoundedRect(ctx, r.ix, r.iy, r.iw, r.ih, 10, opts.bg ?? "#101829");
  strokeRoundedRect(
    ctx,
    r.ix,
    r.iy,
    r.iw,
    r.ih,
    10,
    opts.border ?? "rgba(255,255,255,0.11)",
    opts.borderWidth ?? 1.2,
  );
}

function drawStandardKey(
  ctx: SKRSContext2D,
  icons: LucideIconCache,
  r: KeyRect,
  opts: {
    icon: string;
    iconColor?: string;
    iconFilled?: boolean;
    title: string;
    subtitle?: string;
    bg?: string;
    border?: string;
    titleColor?: string;
    subColor?: string;
    progress?: number;
    progressColor?: string;
  },
): void {
  drawTileShell(ctx, r, { bg: opts.bg, border: opts.border });
  const cx = r.ix + r.iw / 2;
  const hasSub = Boolean(opts.subtitle);
  const hasBar = typeof opts.progress === "number";
  const iconY = hasSub || hasBar ? r.iy + 25 : r.iy + 31;

  icons.drawIcon(
    ctx,
    opts.icon,
    cx,
    iconY,
    27,
    opts.iconColor || "#F8FAFC",
    Boolean(opts.iconFilled),
  );

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = opts.titleColor || "#F8FAFC";
  ctx.font = 'bold 11px "Segoe UI", sans-serif';
  ctx.fillText(
    truncateText(ctx, opts.title, r.iw - 10),
    cx,
    hasSub || hasBar ? r.iy + 46 : r.iy + 54,
  );

  if (opts.subtitle) {
    ctx.fillStyle = opts.subColor || "#94A3B8";
    ctx.font = '600 9.5px "Segoe UI", sans-serif';
    ctx.fillText(truncateText(ctx, opts.subtitle, r.iw - 10), cx, r.iy + 61);
  }

  if (hasBar) {
    const bw = r.iw - 16;
    const pct = Math.max(0, Math.min(100, opts.progress!));
    fillRoundedRect(
      ctx,
      r.ix + 8,
      r.iy + r.ih - 9,
      bw,
      4,
      2,
      "rgba(255,255,255,0.14)",
    );
    if (pct > 0) {
      fillRoundedRect(
        ctx,
        r.ix + 8,
        r.iy + r.ih - 9,
        Math.max(4, (bw * pct) / 100),
        4,
        2,
        opts.progressColor || opts.iconColor || "#38BDF8",
      );
    }
  }
}

function deviceIconForType(type: string): string {
  const t = (type || "").toLowerCase();
  if (t.includes("computer")) return "monitor";
  if (t.includes("smartphone")) return "smartphone";
  if (t.includes("tablet")) return "tablet";
  if (t.includes("tv")) return "tv";
  if (
    t.includes("cast") ||
    t.includes("speaker") ||
    t.includes("avr") ||
    t.includes("stb")
  ) {
    return "speaker";
  }
  return "speaker";
}

function renderKeySlot(
  ctx: SKRSContext2D,
  icons: LucideIconCache,
  artworkCache: ArtworkCache,
  r: KeyRect,
  key: KeySlotConfig,
  state: GridRenderState,
): void {
  const cx = r.ix + r.iw / 2;
  const accent = key.color || "#8B5CF6";

  switch (key.kind) {
    case "empty": {
      drawTileShell(ctx, r, {
        bg: "#0A0F1B",
        border: "rgba(255,255,255,0.04)",
        borderWidth: 1,
      });
      return;
    }

    case "album-art": {
      const { cover } = artworkCache.getCover(
        state.media.artworkDataUrl,
        state.media.artworkHash,
      );
      if (cover && state.media.title) {
        ctx.save();
        roundRectPath(ctx, r.ix, r.iy, r.iw, r.ih, 10);
        ctx.clip();
        ctx.drawImage(cover, r.ix, r.iy, r.iw, r.ih);
        ctx.restore();
        strokeRoundedRect(
          ctx,
          r.ix,
          r.iy,
          r.iw,
          r.ih,
          10,
          state.media.isPlaying ? "#1DB954" : "rgba(255,255,255,0.22)",
          1.6,
        );
      } else {
        drawStandardKey(ctx, icons, r, {
          icon: "music",
          iconColor: "#1DB954",
          title: "Spotify",
          subtitle: "No Track",
          bg: "rgba(29, 185, 84, 0.14)",
          border: "rgba(29, 185, 84, 0.45)",
        });
      }
      return;
    }

    case "now-playing": {
      const playing = state.media.isPlaying;
      const ratio =
        state.media.durationMs > 0
          ? Math.round((state.media.positionMs / state.media.durationMs) * 100)
          : 0;
      drawTileShell(ctx, r, {
        bg: state.media.title ? "rgba(29, 185, 84, 0.15)" : "#101829",
        border: playing ? "rgba(29, 185, 84, 0.55)" : "rgba(255,255,255,0.12)",
      });
      // Badge
      fillRoundedRect(
        ctx,
        r.ix + 10,
        r.iy + 7,
        r.iw - 20,
        14,
        7,
        playing ? "rgba(29, 185, 84, 0.28)" : "rgba(255,255,255,0.08)",
      );
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = playing ? "#4ADE80" : "#94A3B8";
      ctx.font = 'bold 8.5px "Segoe UI", sans-serif';
      ctx.fillText(
        playing ? "PLAYING" : state.media.title ? "PAUSED" : "IDLE",
        cx,
        r.iy + 14.5,
      );

      // Wrapped title (up to 2 lines)
      ctx.textBaseline = "top";
      ctx.fillStyle = "#FFFFFF";
      ctx.font = 'bold 11px "Segoe UI", sans-serif';
      const titleLines = wrapText(
        ctx,
        state.media.title || "Play Music",
        r.iw - 10,
        2,
      );
      titleLines.forEach((line, i) =>
        ctx.fillText(line, cx, r.iy + 25 + i * 13),
      );

      // Artist
      ctx.fillStyle = "#CBD5E1";
      ctx.font = '600 9.5px "Segoe UI", sans-serif';
      ctx.fillText(
        truncateText(ctx, state.media.artist || "Open Spotify", r.iw - 10),
        cx,
        r.iy + 54,
      );

      // Progress bar
      const bw = r.iw - 16;
      fillRoundedRect(
        ctx,
        r.ix + 8,
        r.iy + r.ih - 9,
        bw,
        4,
        2,
        "rgba(255,255,255,0.14)",
      );
      if (ratio > 0) {
        fillRoundedRect(
          ctx,
          r.ix + 8,
          r.iy + r.ih - 9,
          Math.max(4, (bw * ratio) / 100),
          4,
          2,
          "#1DB954",
        );
      }
      return;
    }

    case "media-progress": {
      const ratio =
        state.media.durationMs > 0
          ? Math.round((state.media.positionMs / state.media.durationMs) * 100)
          : 0;
      drawStandardKey(ctx, icons, r, {
        icon: "disc-3",
        iconColor: "#1DB954",
        title: formatMs(state.media.positionMs),
        subtitle:
          state.media.durationMs > 0
            ? `/ ${formatMs(state.media.durationMs)}`
            : "Live",
        progress: ratio,
        progressColor: "#1DB954",
      });
      return;
    }

    case "media-playpause": {
      const playing = state.media.isPlaying;
      drawStandardKey(ctx, icons, r, {
        icon: playing ? "pause" : "play",
        iconColor: "#052E16",
        title: playing ? "Pause" : "Play",
        titleColor: "#052E16",
        bg: "#1DB954",
        border: "#4ADE80",
      });
      return;
    }

    case "media-prev":
      drawStandardKey(ctx, icons, r, {
        icon: key.icon || "skip-back",
        title: key.label || "Prev",
      });
      return;

    case "media-next":
      drawStandardKey(ctx, icons, r, {
        icon: key.icon || "skip-forward",
        title: key.label || "Next",
      });
      return;

    case "media-like": {
      const liked = Boolean(state.media.isLiked);
      drawStandardKey(ctx, icons, r, {
        icon: "heart",
        iconColor: liked ? "#4ADE80" : "#CBD5E1",
        iconFilled: liked,
        title: liked ? "Liked" : "Like",
        bg: liked ? "rgba(29, 185, 84, 0.2)" : undefined,
        border: liked ? "#1DB954" : undefined,
      });
      return;
    }

    case "media-shuffle": {
      const on = Boolean(state.media.shuffle);
      drawStandardKey(ctx, icons, r, {
        icon: "shuffle",
        iconColor: on ? "#4ADE80" : "#94A3B8",
        title: "Shuffle",
        subtitle: on ? "ON" : "OFF",
        bg: on ? "rgba(29, 185, 84, 0.18)" : undefined,
        border: on ? "#1DB954" : undefined,
      });
      return;
    }

    case "media-repeat": {
      const mode = state.media.repeatState || "off";
      const on = mode !== "off";
      drawStandardKey(ctx, icons, r, {
        icon: mode === "track" ? "repeat-1" : "repeat",
        iconColor: on ? "#4ADE80" : "#94A3B8",
        title: "Repeat",
        subtitle: mode.toUpperCase(),
        bg: on ? "rgba(29, 185, 84, 0.18)" : undefined,
        border: on ? "#1DB954" : undefined,
      });
      return;
    }

    case "media-seek": {
      const delta = Number(key.params?.deltaSec ?? 15);
      drawStandardKey(ctx, icons, r, {
        icon: key.icon || (delta < 0 ? "rotate-ccw" : "rotate-cw"),
        title: key.label || `${delta > 0 ? "+" : ""}${delta}s`,
      });
      return;
    }

    case "spotify-device-active": {
      const activeDev =
        state.spotifyDevices.find((d) => d.isActive) ??
        (state.media.deviceName
          ? { name: state.media.deviceName, type: "Speaker" }
          : null);
      drawStandardKey(ctx, icons, r, {
        icon: activeDev ? deviceIconForType(activeDev.type) : "speaker",
        iconColor: "#4ADE80",
        title: activeDev ? activeDev.name : "Speakers",
        subtitle: state.spotifyConnected ? "Tap: Switch" : "Link API",
        bg: "rgba(29, 185, 84, 0.15)",
        border: "rgba(29, 185, 84, 0.5)",
      });
      return;
    }

    case "spotify-device-slot": {
      const idx = Number(key.params?.index ?? 0);
      const dev: SpotifyDevice | undefined = state.spotifyDevices[idx];
      if (!dev) {
        if (idx === 0 && !state.spotifyConnected) {
          drawStandardKey(ctx, icons, r, {
            icon: "link",
            iconColor: "#FBBF24",
            title: "Link Spotify",
            subtitle: "in Studio",
            bg: "rgba(245, 158, 11, 0.14)",
            border: "rgba(245, 158, 11, 0.5)",
          });
        } else {
          drawTileShell(ctx, r, {
            bg: "#0A0F1B",
            border: "rgba(255,255,255,0.05)",
          });
        }
        return;
      }
      drawStandardKey(ctx, icons, r, {
        icon: deviceIconForType(dev.type),
        iconColor: dev.isActive ? "#4ADE80" : "#E2E8F0",
        title: dev.name,
        subtitle: dev.isActive
          ? `ACTIVE${dev.volumePercent !== null ? ` · ${dev.volumePercent}%` : ""}`
          : dev.type,
        bg: dev.isActive ? "rgba(29, 185, 84, 0.22)" : "#101829",
        border: dev.isActive ? "#1DB954" : "rgba(255,255,255,0.12)",
        subColor: dev.isActive ? "#4ADE80" : "#94A3B8",
      });
      return;
    }

    case "spotify-devices-refresh":
      drawStandardKey(ctx, icons, r, {
        icon: "refresh-cw",
        iconColor: "#38BDF8",
        title: "Refresh",
        subtitle: `${state.spotifyDevices.length} found`,
      });
      return;

    case "spotify-vol": {
      const vol = state.media.spotifyVolume ?? 80;
      drawStandardKey(ctx, icons, r, {
        icon: "sliders-vertical",
        iconColor: "#4ADE80",
        title: `Spot ${vol}%`,
        subtitle: "Lower Dial",
        bg: "rgba(29, 185, 84, 0.12)",
        border: "rgba(29, 185, 84, 0.45)",
        progress: vol,
        progressColor: "#1DB954",
      });
      return;
    }

    case "spotify-vol-step": {
      const delta = Number(key.params?.delta ?? 10);
      drawStandardKey(ctx, icons, r, {
        icon: key.icon || "music",
        iconColor: "#4ADE80",
        title: key.label || (delta > 0 ? "Spot +" : "Spot -"),
        subtitle: `${state.media.spotifyVolume ?? 80}%`,
        bg: "rgba(29, 185, 84, 0.12)",
        border: "rgba(29, 185, 84, 0.4)",
      });
      return;
    }

    case "agent-slot": {
      const idx = Number(key.params?.index ?? 0);
      const specificId = key.params?.agentId as string | undefined;
      const agent: AgentInfo | undefined = specificId
        ? state.agents.find((a) => a.id === specificId)
        : state.agents[idx];

      if (!agent) {
        drawTileShell(ctx, r, {
          bg: "#0B1020",
          border: "rgba(255,255,255,0.05)",
        });
        icons.drawIcon(ctx, "bot", cx, r.iy + 31, 22, "#334155");
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#475569";
        ctx.font = '600 9.5px "Segoe UI", sans-serif';
        ctx.fillText(`Agent ${idx + 1}`, cx, r.iy + 52);
        return;
      }

      const col = STATUS_COLORS[agent.status];
      const busy =
        agent.status === "thinking" ||
        agent.status === "coding" ||
        agent.status === "running" ||
        agent.status === "waiting";
      const pulse = busy ? 0.55 + 0.45 * Math.sin(state.tick * 0.5 + idx) : 1;

      drawTileShell(ctx, r, {
        bg: hexWithAlpha(col, 0.14),
        border: hexWithAlpha(col, busy ? 0.4 + pulse * 0.5 : 0.4),
        borderWidth: agent.status === "waiting" ? 2 : 1.3,
      });

      const iconName =
        agent.status === "waiting"
          ? "bell-ring"
          : agent.status === "done"
            ? "check-circle-2"
            : agent.status === "error"
              ? "alert-triangle"
              : agent.status === "thinking"
                ? "sparkles"
                : "bot";

      icons.drawIcon(ctx, iconName, cx, r.iy + 22, 22, col);

      // Pulsing beacon dot top-right
      ctx.fillStyle = hexWithAlpha(col, pulse);
      ctx.beginPath();
      ctx.arc(r.ix + r.iw - 10, r.iy + 10, 3.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#FFFFFF";
      ctx.font = 'bold 10.5px "Segoe UI", sans-serif';
      ctx.fillText(truncateText(ctx, agent.name, r.iw - 10), cx, r.iy + 38);

      ctx.fillStyle = "#CBD5E1";
      ctx.font = '600 9px "Segoe UI", sans-serif';
      ctx.fillText(truncateText(ctx, agent.task, r.iw - 10), cx, r.iy + 52);

      if (typeof agent.progress === "number") {
        const bw = r.iw - 16;
        fillRoundedRect(
          ctx,
          r.ix + 8,
          r.iy + r.ih - 10,
          bw,
          4,
          2,
          "rgba(255,255,255,0.14)",
        );
        fillRoundedRect(
          ctx,
          r.ix + 8,
          r.iy + r.ih - 10,
          Math.max(4, (bw * agent.progress) / 100),
          4,
          2,
          col,
        );
      } else {
        ctx.fillStyle = col;
        ctx.font = 'bold 8.5px "Segoe UI", sans-serif';
        ctx.fillText(agent.status.toUpperCase(), cx, r.iy + 66);
      }
      return;
    }

    case "agents-summary": {
      const active = state.agents.filter(
        (a) =>
          a.status === "thinking" ||
          a.status === "coding" ||
          a.status === "running" ||
          a.status === "waiting",
      ).length;
      drawStandardKey(ctx, icons, r, {
        icon: key.icon || "bot",
        iconColor: "#C084FC",
        title: key.label || "Agents",
        subtitle: `${active} active / ${state.agents.length}`,
        bg: "rgba(139, 92, 246, 0.16)",
        border: "rgba(139, 92, 246, 0.5)",
      });
      return;
    }

    case "agents-clear":
      drawStandardKey(ctx, icons, r, {
        icon: key.icon || "trash-2",
        iconColor: "#F87171",
        title: key.label || "Clear Done",
      });
      return;

    case "agents-test-approval":
      drawStandardKey(ctx, icons, r, {
        icon: key.icon || "shield-alert",
        iconColor: "#FBBF24",
        title: key.label || "Approval",
        subtitle: state.pendingApproval ? "PENDING!" : "Test MCP",
        bg: "rgba(245, 158, 11, 0.14)",
        border: "rgba(245, 158, 11, 0.45)",
      });
      return;

    case "mcp-status":
      drawStandardKey(ctx, icons, r, {
        icon: "plug-zap",
        iconColor: "#C4B5FD",
        title: "MCP Live",
        subtitle: `:${state.serverPort}/mcp`,
        bg: "rgba(139, 92, 246, 0.16)",
        border: "rgba(139, 92, 246, 0.45)",
      });
      return;

    case "telemetry-cpu": {
      drawTileShell(ctx, r, {
        bg: "#0D1726",
        border: "rgba(56, 189, 248, 0.38)",
      });
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#94A3B8";
      ctx.font = 'bold 9.5px "Segoe UI", sans-serif';
      ctx.fillText("CPU", cx, r.iy + 7);
      ctx.fillStyle = "#38BDF8";
      ctx.font = 'bold 21px "Segoe UI", sans-serif';
      ctx.fillText(`${state.telemetry.cpuPercent}%`, cx, r.iy + 20);
      drawSparkline(
        ctx,
        state.telemetry.cpuHistory,
        r.ix + 7,
        r.iy + 48,
        r.iw - 14,
        26,
        "#38BDF8",
        0.3,
      );
      return;
    }

    case "telemetry-ram": {
      drawTileShell(ctx, r, {
        bg: "#141126",
        border: "rgba(168, 85, 247, 0.38)",
      });
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#94A3B8";
      ctx.font = 'bold 9.5px "Segoe UI", sans-serif';
      ctx.fillText("RAM", cx, r.iy + 7);
      ctx.fillStyle = "#C084FC";
      ctx.font = 'bold 21px "Segoe UI", sans-serif';
      ctx.fillText(`${state.telemetry.ramPercent}%`, cx, r.iy + 20);
      ctx.fillStyle = "#94A3B8";
      ctx.font = '600 9.5px "Segoe UI", sans-serif';
      ctx.fillText(
        `${state.telemetry.ramUsedGb}/${state.telemetry.ramTotalGb}G`,
        cx,
        r.iy + 47,
      );
      drawSparkline(
        ctx,
        state.telemetry.ramHistory,
        r.ix + 7,
        r.iy + 60,
        r.iw - 14,
        16,
        "#A855F7",
        0.25,
      );
      return;
    }

    case "telemetry-gpu": {
      drawTileShell(ctx, r, {
        bg: "#0A1D1B",
        border: "rgba(16, 185, 129, 0.38)",
      });
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#94A3B8";
      ctx.font = 'bold 9.5px "Segoe UI", sans-serif';
      ctx.fillText("GPU", cx, r.iy + 7);
      ctx.fillStyle = "#34D399";
      ctx.font = 'bold 21px "Segoe UI", sans-serif';
      ctx.fillText(
        state.telemetry.gpuPercent !== null
          ? `${state.telemetry.gpuPercent}%`
          : "IDLE",
        cx,
        r.iy + 20,
      );
      ctx.fillStyle = "#94A3B8";
      ctx.font = '600 10px "Segoe UI", sans-serif';
      ctx.fillText(
        state.telemetry.gpuTempC !== null
          ? `${state.telemetry.gpuTempC}°C`
          : "Monitor",
        cx,
        r.iy + 48,
      );
      drawSparkline(
        ctx,
        state.telemetry.gpuHistory,
        r.ix + 7,
        r.iy + 62,
        r.iw - 14,
        14,
        "#10B981",
        0.25,
      );
      return;
    }

    case "clock": {
      const timeStr = new Date().toTimeString().slice(0, 5);
      const h = Math.floor(state.telemetry.uptimeSec / 3600);
      const m = Math.floor((state.telemetry.uptimeSec % 3600) / 60);
      drawStandardKey(ctx, icons, r, {
        icon: "clock",
        iconColor: "#E2E8F0",
        title: timeStr,
        subtitle: `Up ${h}h ${m}m`,
      });
      return;
    }

    case "active-app":
      drawStandardKey(ctx, icons, r, {
        icon: "app-window",
        iconColor: "#93C5FD",
        title: state.activeWindow.appName || "Desktop",
        subtitle: "Active App",
      });
      return;

    case "volume-mute": {
      const muted = state.telemetry.muted;
      drawStandardKey(ctx, icons, r, {
        icon: muted ? "volume-x" : "volume-2",
        iconColor: muted ? "#FCA5A5" : "#38BDF8",
        title: muted ? "MUTED" : `Vol ${state.telemetry.volume}%`,
        subtitle: "Tap: Mute",
        bg: muted ? "rgba(239, 68, 68, 0.24)" : undefined,
        border: muted ? "#EF4444" : "rgba(56, 189, 248, 0.35)",
        progress: state.telemetry.volume,
        progressColor: muted ? "#EF4444" : "#38BDF8",
      });
      return;
    }

    case "volume-step": {
      const delta = Number(key.params?.delta ?? 10);
      drawStandardKey(ctx, icons, r, {
        icon: key.icon || (delta > 0 ? "volume-2" : "volume-1"),
        iconColor: "#38BDF8",
        title: key.label || (delta > 0 ? "Vol +" : "Vol -"),
      });
      return;
    }

    case "brightness-step": {
      const delta = Number(key.params?.delta ?? 0.15);
      drawStandardKey(ctx, icons, r, {
        icon: key.icon || (delta > 0 ? "sun" : "sun-dim"),
        iconColor: "#FBBF24",
        title: key.label || (delta > 0 ? "Bright +" : "Dim -"),
        subtitle: `${Math.round(state.brightness * 100)}%`,
      });
      return;
    }

    case "auto-lock":
      drawStandardKey(ctx, icons, r, {
        icon: state.pageLocked ? "lock" : "unlock",
        iconColor: state.pageLocked ? "#FBBF24" : "#34D399",
        title: state.pageLocked ? "LOCKED" : "AUTO",
        subtitle: state.activeWindow.appName || "Switch",
        bg: state.pageLocked ? "rgba(245, 158, 11, 0.18)" : undefined,
        border: state.pageLocked ? "#F59E0B" : undefined,
      });
      return;

    case "haptics-toggle":
      drawStandardKey(ctx, icons, r, {
        icon: "vibrate",
        iconColor: state.hapticsEnabled ? "#C084FC" : "#64748B",
        title: "Haptics",
        subtitle: state.hapticsEnabled ? "ON" : "OFF",
      });
      return;

    case "nav-page":
      drawStandardKey(ctx, icons, r, {
        icon: key.icon || "layout-grid",
        iconColor: accent,
        title: key.label || String(key.params?.page || "Page"),
        subtitle: key.subtitle,
        bg: hexWithAlpha(accent, 0.14),
        border: hexWithAlpha(accent, 0.45),
      });
      return;

    case "open-url":
      drawStandardKey(ctx, icons, r, {
        icon: key.icon || "globe",
        iconColor: accent,
        title: key.label || "Open URL",
        subtitle: key.subtitle || "Browser",
        bg: hexWithAlpha(accent, 0.14),
        border: hexWithAlpha(accent, 0.45),
      });
      return;

    case "run-command":
      drawStandardKey(ctx, icons, r, {
        icon: key.icon || "terminal",
        iconColor: accent,
        title: key.label || "Run Cmd",
        subtitle: key.subtitle || "Shell",
        bg: hexWithAlpha(accent, 0.14),
        border: hexWithAlpha(accent, 0.45),
      });
      return;

    case "webhook":
      drawStandardKey(ctx, icons, r, {
        icon: key.icon || "webhook",
        iconColor: accent,
        title: key.label || "Webhook",
        subtitle: key.subtitle || "HTTP",
        bg: hexWithAlpha(accent, 0.14),
        border: hexWithAlpha(accent, 0.45),
      });
      return;
  }
}

export function renderApprovalGrid(
  ctx: SKRSContext2D,
  icons: LucideIconCache,
  approval: ApprovalRequest,
  tick: number,
): void {
  const pulse = 0.5 + 0.5 * Math.abs(Math.sin(tick * 0.35));
  const amberBorder = hexWithAlpha("#F59E0B", 0.45 + pulse * 0.55);

  const remainSec = approval.expiresAt
    ? Math.max(0, Math.ceil((approval.expiresAt - Date.now()) / 1000))
    : 60;

  for (let slot = 0; slot < 15; slot++) {
    const r = getKeyRect(slot);
    const cx = r.ix + r.iw / 2;

    if (slot === 0) {
      drawStandardKey(ctx, icons, r, {
        icon: "shield-alert",
        iconColor: "#FBBF24",
        title: "APPROVAL",
        subtitle: "Required",
        bg: "rgba(245, 158, 11, 0.2)",
        border: amberBorder,
      });
    } else if (slot === 1) {
      drawStandardKey(ctx, icons, r, {
        icon: "bot",
        iconColor: "#C4B5FD",
        title: approval.agentName,
        subtitle: "Agent",
        bg: "rgba(139, 92, 246, 0.18)",
        border: "rgba(139, 92, 246, 0.5)",
      });
    } else if (slot === 2) {
      drawTileShell(ctx, r, { bg: "#161326", border: amberBorder });
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#FBBF24";
      ctx.font = 'bold 9px "Segoe UI", sans-serif';
      ctx.fillText("ACTION", cx, r.iy + 8);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = 'bold 11px "Segoe UI", sans-serif';
      wrapText(ctx, approval.title, r.iw - 10, 4).forEach((l, i) =>
        ctx.fillText(l, cx, r.iy + 23 + i * 13),
      );
    } else if (slot === 3) {
      drawTileShell(ctx, r, {
        bg: "#121827",
        border: "rgba(255,255,255,0.16)",
      });
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#94A3B8";
      ctx.font = 'bold 9px "Segoe UI", sans-serif';
      ctx.fillText("DETAIL", cx, r.iy + 8);
      ctx.fillStyle = "#CBD5E1";
      ctx.font = '10px "Segoe UI", sans-serif';
      wrapText(ctx, approval.description, r.iw - 10, 4).forEach((l, i) =>
        ctx.fillText(l, cx, r.iy + 22 + i * 13),
      );
    } else if (slot === 4) {
      drawStandardKey(ctx, icons, r, {
        icon: "timer",
        iconColor: "#FBBF24",
        title: `${remainSec}s`,
        subtitle: "Timeout",
      });
    } else if (slot === 7) {
      drawStandardKey(ctx, icons, r, {
        icon: "external-link",
        iconColor: "#93C5FD",
        title: "Focus App",
        subtitle: "Inspect",
      });
    } else if (slot === 10 || slot === 11) {
      drawStandardKey(ctx, icons, r, {
        icon: slot === 10 ? "x" : "x-circle",
        iconColor: "#FCA5A5",
        title: slot === 10 ? "REJECT" : "Deny",
        titleColor: "#FCA5A5",
        bg: "rgba(239, 68, 68, 0.25)",
        border: "#EF4444",
      });
    } else if (slot === 13 || slot === 14) {
      drawStandardKey(ctx, icons, r, {
        icon: slot === 14 ? "check" : "check-circle-2",
        iconColor: "#022C22",
        title: slot === 14 ? "APPROVE" : "Allow",
        titleColor: "#022C22",
        bg: "#10B981",
        border: "#6EE7B7",
      });
    } else {
      drawTileShell(ctx, r, {
        bg: "#090D16",
        border: "rgba(255,255,255,0.04)",
      });
    }
  }
}

export function renderCustomCardGrid(
  ctx: SKRSContext2D,
  icons: LucideIconCache,
  card: CustomCard,
): void {
  const accent = card.accentColor || "#8B5CF6";
  for (let slot = 0; slot < 15; slot++) {
    const r = getKeyRect(slot);
    const cx = r.ix + r.iw / 2;
    if (slot === 6) {
      drawStandardKey(ctx, icons, r, {
        icon: "bell",
        iconColor: accent,
        title: card.subtitle || "Notice",
        bg: hexWithAlpha(accent, 0.2),
        border: accent,
      });
    } else if (slot === 7) {
      drawTileShell(ctx, r, {
        bg: "#131A2C",
        border: accent,
        borderWidth: 1.8,
      });
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#FFFFFF";
      ctx.font = 'bold 11.5px "Segoe UI", sans-serif';
      wrapText(ctx, card.title, r.iw - 10, 4).forEach((l, i) =>
        ctx.fillText(l, cx, r.iy + 12 + i * 14),
      );
    } else if (slot === 8) {
      drawTileShell(ctx, r, {
        bg: "#101829",
        border: hexWithAlpha(accent, 0.5),
      });
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#CBD5E1";
      ctx.font = '10px "Segoe UI", sans-serif';
      wrapText(ctx, card.body || "Tap to dismiss", r.iw - 10, 4).forEach(
        (l, i) => ctx.fillText(l, cx, r.iy + 12 + i * 14),
      );
      if (typeof card.progress === "number") {
        const bw = r.iw - 14;
        fillRoundedRect(
          ctx,
          r.ix + 7,
          r.iy + r.ih - 10,
          bw,
          4,
          2,
          "rgba(255,255,255,0.14)",
        );
        fillRoundedRect(
          ctx,
          r.ix + 7,
          r.iy + r.ih - 10,
          (bw * card.progress) / 100,
          4,
          2,
          accent,
        );
      }
    } else if (slot === 12) {
      drawStandardKey(ctx, icons, r, {
        icon: "x",
        iconColor: "#E2E8F0",
        title: "Dismiss",
      });
    } else {
      drawTileShell(ctx, r, {
        bg: "#090D16",
        border: "rgba(255,255,255,0.04)",
      });
    }
  }
}

/** Renders HUD strictly inside Center Key (slot 7) so it NEVER crosses a physical divider! */
export function renderCenterKeyHud(
  ctx: SKRSContext2D,
  icons: LucideIconCache,
  hud: HudOverlay,
): void {
  const r = getKeyRect(7);
  const icon =
    hud.kind === "spotify-volume"
      ? "music"
      : hud.kind === "volume"
        ? "volume-2"
        : hud.kind === "brightness"
          ? "sun"
          : "bell";
  drawStandardKey(ctx, icons, r, {
    icon,
    iconColor: hud.accentColor,
    title: hud.title,
    subtitle: hud.subtitle,
    bg: "#090E1C",
    border: hud.accentColor,
    progress: hud.value,
    progressColor: hud.accentColor,
  });
}

export function renderPageGrid(
  ctx: SKRSContext2D,
  icons: LucideIconCache,
  artworkCache: ArtworkCache,
  state: GridRenderState,
): void {
  // Pure dark background so the 8px gutters between keys align cleanly with physical dividers
  ctx.fillStyle = "#03050A";
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  if (state.pendingApproval) {
    renderApprovalGrid(ctx, icons, state.pendingApproval, state.tick);
  } else if (state.customCard) {
    renderCustomCardGrid(ctx, icons, state.customCard);
  } else {
    for (let slot = 0; slot < 15; slot++) {
      const rect = getKeyRect(slot);
      const keyCfg = state.page.keys[slot] || { kind: "empty" };
      renderKeySlot(ctx, icons, artworkCache, rect, keyCfg, state);
    }
  }

  if (state.hud && Date.now() < state.hud.expiresAt) {
    renderCenterKeyHud(ctx, icons, state.hud);
  }
}
