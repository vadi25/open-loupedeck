import {
  createCanvas,
  loadImage,
  type Canvas,
  type Image,
  type SKRSContext2D,
} from "@napi-rs/canvas";
import type { AgentStatus, PageId } from "../types.js";

export const CANVAS_W = 480;
export const CANVAS_H = 270;
export const SAFE_X = 20;
export const SAFE_W = 440; // x = 20..460 fits cleanly inside Live S visibleX [15, 465]

export interface TouchZone {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  action: string;
  payload?: any;
}

export const STATUS_COLORS: Record<AgentStatus, string> = {
  idle: "#64748B",
  thinking: "#A855F7",
  coding: "#38BDF8",
  running: "#22D3EE",
  waiting: "#F59E0B",
  done: "#10B981",
  error: "#EF4444",
};

export const PAGE_ACCENTS: Record<PageId, string> = {
  home: "#8B5CF6",
  spotify: "#1DB954",
  agents: "#A855F7",
  telemetry: "#06B6D4",
};

export function roundRectPath(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function fillRoundedRect(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string | CanvasGradient,
): void {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill as any;
  ctx.fill();
}

export function strokeRoundedRect(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  stroke: string,
  lineWidth = 1.5,
): void {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

export function truncateText(
  ctx: SKRSContext2D,
  text: string,
  maxWidth: number,
): string {
  if (!text) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(text.slice(0, mid) + "…").width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return text.slice(0, Math.max(0, lo)) + "…";
}

export function wrapText(
  ctx: SKRSContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = (text || "").split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(truncateText(ctx, current, maxWidth));
  }
  return lines;
}

export function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function drawSparkline(
  ctx: SKRSContext2D,
  values: number[],
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  fillAlpha = 0.2,
): void {
  if (values.length < 2) return;
  ctx.save();
  ctx.beginPath();
  const step = w / (values.length - 1);
  for (let i = 0; i < values.length; i++) {
    const v = Math.max(0, Math.min(100, values[i]));
    const px = x + i * step;
    const py = y + h - (v / 100) * h;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, hexWithAlpha(color, fillAlpha));
  grad.addColorStop(1, hexWithAlpha(color, 0.0));
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();
}

export function hexWithAlpha(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Crisp vector media & UI icons (zero font glyph dependency on Windows/macOS) */
export function drawPlayIcon(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.38, cy - size * 0.5);
  ctx.lineTo(cx + size * 0.52, cy);
  ctx.lineTo(cx - size * 0.38, cy + size * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawPauseIcon(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = color;
  const bw = size * 0.28;
  const bh = size * 0.9;
  const gap = size * 0.18;
  fillRoundedRect(ctx, cx - gap / 2 - bw, cy - bh / 2, bw, bh, 1.5, color);
  fillRoundedRect(ctx, cx + gap / 2, cy - bh / 2, bw, bh, 1.5, color);
  ctx.restore();
}

export function drawSkipIcon(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  size: number,
  dir: "prev" | "next",
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = color;
  const s = dir === "next" ? 1 : -1;
  // Triangle
  ctx.beginPath();
  ctx.moveTo(cx - s * size * 0.42, cy - size * 0.44);
  ctx.lineTo(cx + s * size * 0.24, cy);
  ctx.lineTo(cx - s * size * 0.42, cy + size * 0.44);
  ctx.closePath();
  ctx.fill();
  // End bar
  const barW = size * 0.18;
  const barH = size * 0.84;
  const barX = dir === "next" ? cx + size * 0.26 : cx - size * 0.26 - barW;
  fillRoundedRect(ctx, barX, cy - barH / 2, barW, barH, 1, color);
  ctx.restore();
}

export function drawMusicNoteIcon(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2, size * 0.11);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const r = size * 0.16;
  // Two stems + beam
  const x1 = cx - size * 0.2;
  const x2 = cx + size * 0.24;
  const yTop1 = cy - size * 0.26;
  const yTop2 = cy - size * 0.36;
  const yBot1 = cy + size * 0.28;
  const yBot2 = cy + size * 0.18;
  ctx.beginPath();
  ctx.moveTo(x1, yBot1);
  ctx.lineTo(x1, yTop1);
  ctx.lineTo(x2, yTop2);
  ctx.lineTo(x2, yBot2);
  ctx.stroke();
  // Note heads
  ctx.beginPath();
  ctx.ellipse(x1 - r * 0.55, yBot1, r, r * 0.76, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x2 - r * 0.55, yBot2, r, r * 0.76, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawHeartIcon(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  size: number,
  filled: boolean,
  color: string,
): void {
  ctx.save();
  const s = size * 0.48;
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.8);
  ctx.bezierCurveTo(
    cx - s * 1.3,
    cy + s * 0.1,
    cx - s * 1.1,
    cy - s * 0.95,
    cx,
    cy - s * 0.3,
  );
  ctx.bezierCurveTo(
    cx + s * 1.1,
    cy - s * 0.95,
    cx + s * 1.3,
    cy + s * 0.1,
    cx,
    cy + s * 0.8,
  );
  ctx.closePath();
  if (filled) {
    ctx.fillStyle = color;
    ctx.fill();
  } else {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}

export function drawCheckIcon(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.42, cy);
  ctx.lineTo(cx - size * 0.1, cy + size * 0.34);
  ctx.lineTo(cx + size * 0.46, cy - size * 0.34);
  ctx.stroke();
  ctx.restore();
}

export function drawCrossIcon(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  const r = size * 0.34;
  ctx.beginPath();
  ctx.moveTo(cx - r, cy - r);
  ctx.lineTo(cx + r, cy + r);
  ctx.moveTo(cx + r, cy - r);
  ctx.lineTo(cx - r, cy + r);
  ctx.stroke();
  ctx.restore();
}

export function drawTopBar(
  ctx: SKRSContext2D,
  activePage: PageId,
  pageLocked: boolean,
  activeAppName: string,
  zones: TouchZone[],
): void {
  const tabs: Array<{ id: PageId; label: string }> = [
    { id: "home", label: "HOME" },
    { id: "spotify", label: "MUSIC" },
    { id: "agents", label: "AGENTS" },
    { id: "telemetry", label: "SYS" },
  ];

  let tx = SAFE_X;
  const ty = 8;
  const th = 22;

  for (const tab of tabs) {
    const tw = tab.id === "agents" ? 68 : tab.id === "spotify" ? 60 : 54;
    const active = tab.id === activePage;
    fillRoundedRect(
      ctx,
      tx,
      ty,
      tw,
      th,
      6,
      active ? PAGE_ACCENTS[tab.id] : "rgba(255,255,255,0.08)",
    );
    ctx.fillStyle = active ? "#FFFFFF" : "#94A3B8";
    ctx.font = active
      ? 'bold 11px "Segoe UI", sans-serif'
      : '600 11px "Segoe UI", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(tab.label, tx + tw / 2, ty + th / 2 + 0.5);

    zones.push({
      id: `tab-${tab.id}`,
      x: tx,
      y: 0,
      w: tw,
      h: 34,
      action: "page",
      payload: tab.id,
    });
    tx += tw + 6;
  }

  // Right side: active app + lock pill + clock
  const now = new Date();
  const timeStr = now.toTimeString().slice(0, 5);

  const lockW = 42;
  const lockX = SAFE_X + SAFE_W - lockW;
  fillRoundedRect(
    ctx,
    lockX,
    ty,
    lockW,
    th,
    6,
    pageLocked ? "rgba(245, 158, 11, 0.25)" : "rgba(255,255,255,0.08)",
  );
  if (pageLocked) {
    strokeRoundedRect(ctx, lockX, ty, lockW, th, 6, "#F59E0B", 1);
  }
  ctx.fillStyle = pageLocked ? "#FBBF24" : "#94A3B8";
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(
    pageLocked ? "LOCK" : "AUTO",
    lockX + lockW / 2,
    ty + th / 2 + 0.5,
  );
  zones.push({
    id: "toggle-lock",
    x: lockX - 4,
    y: 0,
    w: lockW + 8,
    h: 34,
    action: "toggle-lock",
  });

  // Clock + active app name
  ctx.textAlign = "right";
  ctx.fillStyle = "#E2E8F0";
  ctx.font = 'bold 12px "Segoe UI", sans-serif';
  ctx.fillText(timeStr, lockX - 8, ty + th / 2 + 0.5);

  if (activeAppName) {
    ctx.fillStyle = "#64748B";
    ctx.font = '600 10px "Segoe UI", sans-serif';
    const appClip = truncateText(ctx, activeAppName, 76);
    ctx.fillText(appClip, lockX - 48, ty + th / 2 + 0.5);
  }
}

/** Caches decoded artwork Image + pre-blurred full-screen ambient backdrop */
export class ArtworkCache {
  private lastKey = "";
  private coverImg: Image | null = null;
  private blurredBg: Canvas | null = null;
  private loadingKey = "";

  public getCover(
    dataUrl?: string,
    key?: string,
  ): {
    cover: Image | null;
    blurredBg: Canvas | null;
  } {
    if (!dataUrl) {
      return { cover: null, blurredBg: null };
    }
    const cacheKey = key || dataUrl.slice(0, 64);
    if (cacheKey === this.lastKey) {
      return { cover: this.coverImg, blurredBg: this.blurredBg };
    }
    if (cacheKey !== this.loadingKey) {
      this.loadingKey = cacheKey;
      void this.decode(dataUrl, cacheKey);
    }
    return { cover: this.coverImg, blurredBg: this.blurredBg };
  }

  private async decode(dataUrl: string, key: string): Promise<void> {
    try {
      const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
      const buf = Buffer.from(base64, "base64");
      const img = await loadImage(buf);

      // Build soft ambient blurred background by downscaling to 32x18 then upscaling smoothly
      const tiny = createCanvas(28, 16);
      const tctx = tiny.getContext("2d");
      tctx.drawImage(img, 0, 0, 28, 16);

      const bg = createCanvas(CANVAS_W, CANVAS_H);
      const bctx = bg.getContext("2d");
      bctx.imageSmoothingEnabled = true;
      bctx.drawImage(tiny, -20, -20, CANVAS_W + 40, CANVAS_H + 40);
      // Dark atmospheric scrim so typography stays super crisp
      const grad = bctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
      grad.addColorStop(0, "rgba(9, 13, 24, 0.72)");
      grad.addColorStop(0.55, "rgba(9, 13, 24, 0.78)");
      grad.addColorStop(1, "rgba(9, 13, 24, 0.88)");
      bctx.fillStyle = grad;
      bctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      this.coverImg = img;
      this.blurredBg = bg;
      this.lastKey = key;
    } catch {
      // ignore malformed image
    }
  }
}
