import type { SKRSContext2D } from '@napi-rs/canvas';
import type { ApprovalRequest, CustomCard } from '../../types.js';
import {
  CANVAS_H,
  CANVAS_W,
  SAFE_W,
  SAFE_X,
  drawCheckIcon,
  drawCrossIcon,
  fillRoundedRect,
  hexWithAlpha,
  strokeRoundedRect,
  truncateText,
  wrapText,
  type TouchZone,
} from '../ui.js';

export function renderApprovalTakeover(
  ctx: SKRSContext2D,
  approval: ApprovalRequest,
  tick: number
): TouchZone[] {
  const zones: TouchZone[] = [];

  const bg = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
  bg.addColorStop(0, '#1C1208');
  bg.addColorStop(0.5, '#17111F');
  bg.addColorStop(1, '#0F172A');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Pulsing amber alert frame
  const pulse = 0.45 + 0.55 * Math.abs(Math.sin(tick * 0.35));
  strokeRoundedRect(
    ctx,
    SAFE_X,
    10,
    SAFE_W,
    CANVAS_H - 20,
    14,
    hexWithAlpha('#F59E0B', pulse),
    3
  );

  // Header badge
  fillRoundedRect(ctx, SAFE_X + 14, 22, 160, 24, 6, 'rgba(245, 158, 11, 0.25)');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FBBF24';
  ctx.font = 'bold 11px "Segoe UI", sans-serif';
  ctx.fillText('AGENT APPROVAL NEEDED', SAFE_X + 22, 34);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#CBD5E1';
  ctx.font = 'bold 12px "Segoe UI", sans-serif';
  ctx.fillText(truncateText(ctx, approval.agentName, 220), SAFE_X + SAFE_W - 14, 34);

  // Action title
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 20px "Segoe UI", sans-serif';
  ctx.fillText(truncateText(ctx, approval.title, SAFE_W - 28), SAFE_X + 14, 58);

  // Description lines
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '13px "Segoe UI", sans-serif';
  const lines = wrapText(ctx, approval.description, SAFE_W - 28, 3);
  lines.forEach((line, idx) => {
    ctx.fillText(line, SAFE_X + 14, 90 + idx * 19);
  });

  // Giant tactile REJECT & APPROVE buttons
  const btnY = 176;
  const btnH = 72;
  const gap = 12;
  const btnW = (SAFE_W - 28 - gap) / 2;

  // Reject button
  const rejX = SAFE_X + 14;
  fillRoundedRect(ctx, rejX, btnY, btnW, btnH, 12, 'rgba(239, 68, 68, 0.22)');
  strokeRoundedRect(ctx, rejX, btnY, btnW, btnH, 12, '#EF4444', 2);
  drawCrossIcon(ctx, rejX + btnW / 2 - 48, btnY + btnH / 2, 18, '#FCA5A5');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FCA5A5';
  ctx.font = 'bold 19px "Segoe UI", sans-serif';
  ctx.fillText('REJECT', rejX + btnW / 2 + 12, btnY + btnH / 2);
  zones.push({
    id: 'approval-reject',
    x: rejX,
    y: btnY,
    w: btnW,
    h: btnH,
    action: 'approval-reject',
    payload: approval.id,
  });

  // Approve button
  const appX = rejX + btnW + gap;
  fillRoundedRect(ctx, appX, btnY, btnW, btnH, 12, '#10B981');
  strokeRoundedRect(ctx, appX, btnY, btnW, btnH, 12, '#6EE7B7', 2);
  drawCheckIcon(ctx, appX + btnW / 2 - 54, btnY + btnH / 2, 20, '#022C22');
  ctx.fillStyle = '#022C22';
  ctx.font = 'bold 19px "Segoe UI", sans-serif';
  ctx.fillText('APPROVE', appX + btnW / 2 + 12, btnY + btnH / 2);
  zones.push({
    id: 'approval-approve',
    x: appX,
    y: btnY,
    w: btnW,
    h: btnH,
    action: 'approval-approve',
    payload: approval.id,
  });

  return zones;
}

export function renderCustomCardOverlay(
  ctx: SKRSContext2D,
  card: CustomCard
): TouchZone[] {
  const accent = card.accentColor || '#8B5CF6';
  const bg = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
  bg.addColorStop(0, '#090D16');
  bg.addColorStop(1, '#111827');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  fillRoundedRect(ctx, SAFE_X, 16, SAFE_W, CANVAS_H - 32, 16, 'rgba(15, 23, 42, 0.92)');
  strokeRoundedRect(ctx, SAFE_X, 16, SAFE_W, CANVAS_H - 32, 16, accent, 2);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = accent;
  ctx.font = 'bold 11px "Segoe UI", sans-serif';
  ctx.fillText((card.subtitle || 'AGENT CARD').toUpperCase(), SAFE_X + 18, 32);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px "Segoe UI", sans-serif';
  ctx.fillText(truncateText(ctx, card.title, SAFE_W - 36), SAFE_X + 18, 56);

  if (card.body) {
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '14px "Segoe UI", sans-serif';
    const lines = wrapText(ctx, card.body, SAFE_W - 36, 4);
    lines.forEach((l, i) => ctx.fillText(l, SAFE_X + 18, 96 + i * 22));
  }

  if (typeof card.progress === 'number') {
    const pct = Math.max(0, Math.min(100, card.progress));
    fillRoundedRect(ctx, SAFE_X + 18, 200, SAFE_W - 36, 10, 5, 'rgba(255,255,255,0.12)');
    fillRoundedRect(
      ctx,
      SAFE_X + 18,
      200,
      Math.max(8, ((SAFE_W - 36) * pct) / 100),
      10,
      5,
      accent
    );
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748B';
  ctx.font = '11px "Segoe UI", sans-serif';
  ctx.fillText('Tap anywhere to dismiss', CANVAS_W / 2, CANVAS_H - 34);

  return [
    {
      id: 'dismiss-custom-card',
      x: 0,
      y: 0,
      w: CANVAS_W,
      h: CANVAS_H,
      action: 'dismiss-card',
    },
  ];
}
