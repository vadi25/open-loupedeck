import type { SKRSContext2D } from '@napi-rs/canvas';
import type { ActiveWindowInfo, AgentInfo } from '../../types.js';
import {
  CANVAS_H,
  CANVAS_W,
  SAFE_W,
  SAFE_X,
  STATUS_COLORS,
  drawTopBar,
  fillRoundedRect,
  hexWithAlpha,
  strokeRoundedRect,
  truncateText,
  type TouchZone,
} from '../ui.js';

export function renderAgentsPage(
  ctx: SKRSContext2D,
  state: {
    agents: AgentInfo[];
    activeWindow: ActiveWindowInfo;
    pageLocked: boolean;
    serverPort: number;
    tick: number;
  }
): TouchZone[] {
  const zones: TouchZone[] = [];

  const bg = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
  bg.addColorStop(0, '#090916');
  bg.addColorStop(0.5, '#130F26');
  bg.addColorStop(1, '#090D16');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  drawTopBar(ctx, 'agents', state.pageLocked, state.activeWindow.appName, zones);

  const gridY = 38;
  const gridH = 190;
  const visible = state.agents.slice(0, 6);

  if (visible.length === 0) {
    fillRoundedRect(ctx, SAFE_X, gridY + 10, SAFE_W, gridH - 20, 14, 'rgba(30, 27, 75, 0.5)');
    strokeRoundedRect(ctx, SAFE_X, gridY + 10, SAFE_W, gridH - 20, 14, 'rgba(139, 92, 246, 0.4)', 1.2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 18px "Segoe UI", sans-serif';
    ctx.fillText('AI Agent Mission Control', CANVAS_W / 2, gridY + 62);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '13px "Segoe UI", sans-serif';
    ctx.fillText('Connect Claude Code, Antigravity, Codex, or custom agents', CANVAS_W / 2, gridY + 92);
    ctx.fillStyle = '#A78BFA';
    ctx.font = 'bold 12px "Segoe UI", sans-serif';
    ctx.fillText(`MCP: http://localhost:${state.serverPort}/mcp`, CANVAS_W / 2, gridY + 122);
    ctx.fillStyle = '#64748B';
    ctx.font = '11px "Segoe UI", sans-serif';
    ctx.fillText('Tap "Simulate Agent" in Studio to preview live cards', CANVAS_W / 2, gridY + 148);
  } else {
    const cols = 2;
    const rows = 3;
    const gapX = 8;
    const gapY = 8;
    const cardW = (SAFE_W - gapX * (cols - 1)) / cols;
    const cardH = (gridH - gapY * (rows - 1)) / rows;

    visible.forEach((agent, idx) => {
      const colIdx = idx % cols;
      const rowIdx = Math.floor(idx / cols);
      const cx = SAFE_X + colIdx * (cardW + gapX);
      const cy = gridY + rowIdx * (cardH + gapY);

      const accent = STATUS_COLORS[agent.status];
      const isBusy =
        agent.status === 'thinking' ||
        agent.status === 'coding' ||
        agent.status === 'running' ||
        agent.status === 'waiting';
      const pulse = isBusy ? 0.5 + 0.5 * Math.sin(state.tick * 0.5 + idx) : 0.9;

      fillRoundedRect(ctx, cx, cy, cardW, cardH, 10, 'rgba(15, 23, 42, 0.85)');
      strokeRoundedRect(
        ctx,
        cx,
        cy,
        cardW,
        cardH,
        10,
        hexWithAlpha(accent, isBusy ? 0.45 + pulse * 0.45 : 0.3),
        agent.status === 'waiting' ? 2 : 1.2
      );

      // Animated status beacon
      ctx.fillStyle = hexWithAlpha(accent, pulse);
      ctx.beginPath();
      ctx.arc(cx + 14, cy + 16, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Name & status badge
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 13px "Segoe UI", sans-serif';
      ctx.fillText(truncateText(ctx, agent.name, cardW - 86), cx + 25, cy + 8);

      ctx.textAlign = 'right';
      ctx.fillStyle = accent;
      ctx.font = 'bold 9px "Segoe UI", sans-serif';
      ctx.fillText(agent.status.toUpperCase(), cx + cardW - 10, cy + 10);

      // Task line
      ctx.textAlign = 'left';
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '11px "Segoe UI", sans-serif';
      ctx.fillText(truncateText(ctx, agent.task, cardW - 20), cx + 10, cy + 28);

      // Optional progress bar or provider/model footer
      if (typeof agent.progress === 'number') {
        fillRoundedRect(ctx, cx + 10, cy + cardH - 10, cardW - 20, 4, 2, 'rgba(255,255,255,0.12)');
        fillRoundedRect(
          ctx,
          cx + 10,
          cy + cardH - 10,
          Math.max(4, ((cardW - 20) * agent.progress) / 100),
          4,
          2,
          accent
        );
      } else {
        ctx.fillStyle = '#64748B';
        ctx.font = '10px "Segoe UI", sans-serif';
        const meta = [agent.model, agent.tokens ? `${agent.tokens} tok` : null]
          .filter(Boolean)
          .join(' • ');
        if (meta) {
          ctx.fillText(truncateText(ctx, meta, cardW - 20), cx + 10, cy + 44);
        }
      }

      zones.push({
        id: `agent-card-${agent.id}`,
        x: cx,
        y: cy,
        w: cardW,
        h: cardH,
        action: 'focus-agent',
        payload: agent.id,
      });
    });
  }

  // Bottom action bar
  const barY = 234;
  const barH = 28;
  const clearW = 118;
  fillRoundedRect(ctx, SAFE_X, barY, clearW, barH, 7, 'rgba(255,255,255,0.08)');
  ctx.fillStyle = '#CBD5E1';
  ctx.font = 'bold 11px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CLEAR DONE', SAFE_X + clearW / 2, barY + barH / 2);
  zones.push({ id: 'agents-clear', x: SAFE_X, y: barY, w: clearW, h: barH, action: 'clear-agents' });

  const demoW = 128;
  const demoX = SAFE_X + clearW + 8;
  fillRoundedRect(ctx, demoX, barY, demoW, barH, 7, 'rgba(139, 92, 246, 0.25)');
  strokeRoundedRect(ctx, demoX, barY, demoW, barH, 7, 'rgba(139, 92, 246, 0.6)', 1);
  ctx.fillStyle = '#DDD6FE';
  ctx.fillText('TEST APPROVAL', demoX + demoW / 2, barY + barH / 2);
  zones.push({ id: 'agents-demo-approval', x: demoX, y: barY, w: demoW, h: barH, action: 'demo-approval' });

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748B';
  ctx.font = '600 10px "Segoe UI", sans-serif';
  ctx.fillText(`TOTAL: ${state.agents.length}  •  MCP READY`, SAFE_X + SAFE_W, barY + barH / 2);

  return zones;
}
