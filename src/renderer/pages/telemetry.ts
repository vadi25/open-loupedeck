import type { SKRSContext2D } from '@napi-rs/canvas';
import type { ActiveWindowInfo, TelemetrySnapshot } from '../../types.js';
import {
  CANVAS_H,
  CANVAS_W,
  SAFE_W,
  SAFE_X,
  drawSparkline,
  drawTopBar,
  fillRoundedRect,
  strokeRoundedRect,
  type TouchZone,
} from '../ui.js';

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}h ${m}m`;
}

export function renderTelemetryPage(
  ctx: SKRSContext2D,
  state: {
    telemetry: TelemetrySnapshot;
    activeWindow: ActiveWindowInfo;
    pageLocked: boolean;
    brightness: number;
  }
): TouchZone[] {
  const zones: TouchZone[] = [];

  const bg = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
  bg.addColorStop(0, '#06121C');
  bg.addColorStop(0.5, '#0B1726');
  bg.addColorStop(1, '#080E18');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  drawTopBar(ctx, 'telemetry', state.pageLocked, state.activeWindow.appName, zones);

  // Three rich live telemetry cards across top (CPU, RAM, GPU)
  const topY = 38;
  const cardH = 132;
  const gap = 8;
  const cardW = (SAFE_W - gap * 2) / 3;

  const cards = [
    {
      label: 'CPU LOAD',
      value: `${state.telemetry.cpuPercent}%`,
      sub: `Up ${formatUptime(state.telemetry.uptimeSec)}`,
      color: '#38BDF8',
      history: state.telemetry.cpuHistory,
    },
    {
      label: 'MEMORY',
      value: `${state.telemetry.ramPercent}%`,
      sub: `${state.telemetry.ramUsedGb}/${state.telemetry.ramTotalGb} GB`,
      color: '#A855F7',
      history: state.telemetry.ramHistory,
    },
    {
      label: 'GPU',
      value: state.telemetry.gpuPercent !== null ? `${state.telemetry.gpuPercent}%` : 'N/A',
      sub:
        state.telemetry.gpuTempC !== null
          ? `${state.telemetry.gpuTempC}°C`
          : state.telemetry.gpuName?.slice(0, 14) || 'Active',
      color: '#10B981',
      history: state.telemetry.gpuHistory,
    },
  ];

  cards.forEach((c, idx) => {
    const x = SAFE_X + idx * (cardW + gap);
    fillRoundedRect(ctx, x, topY, cardW, cardH, 12, 'rgba(15, 23, 42, 0.86)');
    strokeRoundedRect(ctx, x, topY, cardW, cardH, 12, 'rgba(255,255,255,0.1)', 1.2);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#94A3B8';
    ctx.font = 'bold 10px "Segoe UI", sans-serif';
    ctx.fillText(c.label, x + 12, topY + 10);

    ctx.fillStyle = c.color;
    ctx.font = 'bold 26px "Segoe UI", sans-serif';
    ctx.fillText(c.value, x + 12, topY + 26);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '11px "Segoe UI", sans-serif';
    ctx.fillText(c.sub, x + 12, topY + 58);

    drawSparkline(ctx, c.history, x + 8, topY + 76, cardW - 16, 48, c.color, 0.3);
  });

  // Bottom Row: Master Audio Control + Deck Brightness Control
  const botY = 180;
  const botH = 80;
  const halfW = (SAFE_W - 8) / 2;

  // Volume Card
  const muted = state.telemetry.muted;
  fillRoundedRect(
    ctx,
    SAFE_X,
    botY,
    halfW,
    botH,
    12,
    muted ? 'rgba(127, 29, 29, 0.35)' : 'rgba(15, 23, 42, 0.88)'
  );
  strokeRoundedRect(
    ctx,
    SAFE_X,
    botY,
    halfW,
    botH,
    12,
    muted ? '#EF4444' : 'rgba(56, 189, 248, 0.35)',
    1.2
  );

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = muted ? '#FCA5A5' : '#94A3B8';
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.fillText(muted ? 'AUDIO • MUTED' : 'MASTER VOLUME', SAFE_X + 12, botY + 10);

  ctx.textAlign = 'right';
  ctx.fillStyle = muted ? '#EF4444' : '#F8FAFC';
  ctx.font = 'bold 16px "Segoe UI", sans-serif';
  ctx.fillText(`${state.telemetry.volume}%`, SAFE_X + halfW - 12, botY + 8);

  // Volume bar
  fillRoundedRect(ctx, SAFE_X + 12, botY + 34, halfW - 24, 8, 4, 'rgba(255,255,255,0.12)');
  fillRoundedRect(
    ctx,
    SAFE_X + 12,
    botY + 34,
    ((halfW - 24) * state.telemetry.volume) / 100,
    8,
    4,
    muted ? '#EF4444' : '#38BDF8'
  );

  // Tactile buttons: -10 / MUTE / +10
  const vBtnW = (halfW - 36) / 3;
  const vBtnY = botY + 48;
  const vBtns = [
    { label: '−', action: 'vol-down' },
    { label: muted ? 'UNMUTE' : 'MUTE', action: 'toggle-mute' },
    { label: '+', action: 'vol-up' },
  ];
  vBtns.forEach((b, i) => {
    const bx = SAFE_X + 12 + i * (vBtnW + 6);
    fillRoundedRect(ctx, bx, vBtnY, vBtnW, 24, 6, 'rgba(255,255,255,0.1)');
    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(b.label, bx + vBtnW / 2, vBtnY + 12);
    zones.push({ id: `tel-${b.action}`, x: bx, y: vBtnY, w: vBtnW, h: 26, action: b.action });
  });

  // Brightness Card
  const brX = SAFE_X + halfW + 8;
  const brPct = Math.round(state.brightness * 100);
  fillRoundedRect(ctx, brX, botY, halfW, botH, 12, 'rgba(15, 23, 42, 0.88)');
  strokeRoundedRect(ctx, brX, botY, halfW, botH, 12, 'rgba(245, 158, 11, 0.35)', 1.2);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.fillText('DECK BRIGHTNESS', brX + 12, botY + 10);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#FBBF24';
  ctx.font = 'bold 16px "Segoe UI", sans-serif';
  ctx.fillText(`${brPct}%`, brX + halfW - 12, botY + 8);

  fillRoundedRect(ctx, brX + 12, botY + 34, halfW - 24, 8, 4, 'rgba(255,255,255,0.12)');
  fillRoundedRect(ctx, brX + 12, botY + 34, ((halfW - 24) * brPct) / 100, 8, 4, '#F59E0B');

  const bBtnW = (halfW - 30) / 2;
  const bBtns = [
    { label: 'DIM', action: 'bright-down' },
    { label: 'BRIGHT', action: 'bright-up' },
  ];
  bBtns.forEach((b, i) => {
    const bx = brX + 12 + i * (bBtnW + 6);
    fillRoundedRect(ctx, bx, vBtnY, bBtnW, 24, 6, 'rgba(255,255,255,0.1)');
    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(b.label, bx + bBtnW / 2, vBtnY + 12);
    zones.push({ id: `tel-${b.action}`, x: bx, y: vBtnY, w: bBtnW, h: 26, action: b.action });
  });

  return zones;
}
