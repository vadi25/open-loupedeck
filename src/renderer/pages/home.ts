import type { SKRSContext2D } from '@napi-rs/canvas';
import type { ActiveWindowInfo, AgentInfo, MediaTrack, TelemetrySnapshot } from '../../types.js';
import {
  ArtworkCache,
  CANVAS_H,
  CANVAS_W,
  SAFE_W,
  SAFE_X,
  STATUS_COLORS,
  drawMusicNoteIcon,
  drawPauseIcon,
  drawPlayIcon,
  drawSkipIcon,
  drawSparkline,
  drawTopBar,
  fillRoundedRect,
  hexWithAlpha,
  roundRectPath,
  strokeRoundedRect,
  truncateText,
  type TouchZone,
} from '../ui.js';

export function renderHomePage(
  ctx: SKRSContext2D,
  state: {
    media: MediaTrack;
    agents: AgentInfo[];
    telemetry: TelemetrySnapshot;
    activeWindow: ActiveWindowInfo;
    pageLocked: boolean;
    tick: number;
  },
  artworkCache: ArtworkCache
): TouchZone[] {
  const zones: TouchZone[] = [];

  // Deep slate gradient background
  const bg = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
  bg.addColorStop(0, '#090D16');
  bg.addColorStop(0.5, '#101627');
  bg.addColorStop(1, '#0B1220');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  drawTopBar(ctx, 'home', state.pageLocked, state.activeWindow.appName, zones);

  // ---- LEFT HERO CARD: LIVE SPOTIFY / MEDIA (232 x 148) ----
  const mX = SAFE_X;
  const mY = 38;
  const mW = 232;
  const mH = 148;

  const { cover, blurredBg } = artworkCache.getCover(
    state.media.artworkDataUrl,
    state.media.artworkHash
  );

  ctx.save();
  roundRectPath(ctx, mX, mY, mW, mH, 12);
  ctx.clip();
  if (blurredBg && state.media.title) {
    ctx.drawImage(blurredBg, 0, 0, CANVAS_W, CANVAS_H, mX, mY, mW, mH);
  } else {
    const mGrad = ctx.createLinearGradient(mX, mY, mX + mW, mY + mH);
    mGrad.addColorStop(0, '#122620');
    mGrad.addColorStop(1, '#0F172A');
    ctx.fillStyle = mGrad;
    ctx.fillRect(mX, mY, mW, mH);
  }
  ctx.restore();
  strokeRoundedRect(
    ctx,
    mX,
    mY,
    mW,
    mH,
    12,
    state.media.isPlaying ? 'rgba(29, 185, 84, 0.55)' : 'rgba(255,255,255,0.12)',
    1.2
  );

  // Cover thumbnail (74x74)
  const artX = mX + 12;
  const artY = mY + 12;
  const artS = 74;
  if (cover && state.media.title) {
    ctx.save();
    roundRectPath(ctx, artX, artY, artS, artS, 8);
    ctx.clip();
    ctx.drawImage(cover, artX, artY, artS, artS);
    ctx.restore();
  } else {
    fillRoundedRect(ctx, artX, artY, artS, artS, 8, 'rgba(29, 185, 84, 0.16)');
    drawMusicNoteIcon(ctx, artX + artS / 2, artY + artS / 2, 34, '#1DB954');
  }

  // Tap artwork area -> full-bleed Spotify page
  zones.push({
    id: 'home-open-spotify',
    x: mX,
    y: mY,
    w: mW,
    h: 96,
    action: 'page',
    payload: 'spotify',
  });

  // Track text
  const textX = artX + artS + 10;
  const textMaxW = mW - (artS + 32);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  ctx.fillStyle = state.media.isPlaying ? '#1DB954' : '#94A3B8';
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.fillText(
    state.media.title ? (state.media.isPlaying ? 'NOW PLAYING' : 'PAUSED') : 'SPOTIFY / MEDIA',
    textX,
    artY + 2
  );

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 15px "Segoe UI", sans-serif';
  ctx.fillText(
    truncateText(ctx, state.media.title || 'Nothing Playing', textMaxW),
    textX,
    artY + 20
  );

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 12px "Segoe UI", sans-serif';
  ctx.fillText(
    truncateText(ctx, state.media.artist || 'Play a song in Spotify', textMaxW),
    textX,
    artY + 41
  );

  if (state.media.album) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '11px "Segoe UI", sans-serif';
    ctx.fillText(truncateText(ctx, state.media.album, textMaxW), textX, artY + 59);
  }

  // Progress bar
  const barX = mX + 12;
  const barY = mY + 95;
  const barW = mW - 24;
  fillRoundedRect(ctx, barX, barY, barW, 4, 2, 'rgba(255,255,255,0.16)');
  const progressRatio =
    state.media.durationMs > 0
      ? Math.max(0, Math.min(1, state.media.positionMs / state.media.durationMs))
      : 0;
  if (progressRatio > 0) {
    fillRoundedRect(ctx, barX, barY, Math.max(4, barW * progressRatio), 4, 2, '#1DB954');
  }

  // Inline transport buttons: Prev / Play-Pause / Next
  const btnY = mY + 108;
  const btnH = 30;
  const btnW = (mW - 36) / 3;
  const transport: Array<{ icon: 'prev' | 'playpause' | 'next'; action: string; primary?: boolean }> = [
    { icon: 'prev', action: 'media-prev' },
    { icon: 'playpause', action: 'media-playpause', primary: true },
    { icon: 'next', action: 'media-next' },
  ];
  transport.forEach((b, i) => {
    const bx = mX + 12 + i * (btnW + 6);
    fillRoundedRect(
      ctx,
      bx,
      btnY,
      btnW,
      btnH,
      7,
      b.primary ? '#1DB954' : 'rgba(255,255,255,0.12)'
    );
    const col = b.primary ? '#052E16' : '#F8FAFC';
    const cx = bx + btnW / 2;
    const cy = btnY + btnH / 2;
    if (b.icon === 'prev') drawSkipIcon(ctx, cx, cy, 13, 'prev', col);
    else if (b.icon === 'next') drawSkipIcon(ctx, cx, cy, 13, 'next', col);
    else if (state.media.isPlaying) drawPauseIcon(ctx, cx, cy, 13, col);
    else drawPlayIcon(ctx, cx, cy, 13, col);
    zones.push({
      id: `home-${b.action}`,
      x: bx,
      y: btnY,
      w: btnW,
      h: btnH,
      action: b.action,
    });
  });

  // ---- RIGHT CARD: AI AGENTS MONITOR (200 x 148) ----
  const aX = mX + mW + 8;
  const aY = mY;
  const aW = SAFE_W - mW - 8;
  const aH = mH;

  fillRoundedRect(ctx, aX, aY, aW, aH, 12, 'rgba(30, 27, 75, 0.55)');
  const hasWaiting = state.agents.some((a) => a.status === 'waiting');
  strokeRoundedRect(
    ctx,
    aX,
    aY,
    aW,
    aH,
    12,
    hasWaiting ? '#F59E0B' : 'rgba(139, 92, 246, 0.45)',
    hasWaiting ? 2 : 1.2
  );

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#C4B5FD';
  ctx.font = 'bold 11px "Segoe UI", sans-serif';
  ctx.fillText('AI AGENTS', aX + 12, aY + 10);

  const activeCount = state.agents.filter(
    (a) => a.status === 'thinking' || a.status === 'coding' || a.status === 'running' || a.status === 'waiting'
  ).length;
  ctx.textAlign = 'right';
  ctx.fillStyle = activeCount > 0 ? '#34D399' : '#64748B';
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.fillText(`${activeCount} ACTIVE`, aX + aW - 12, aY + 11);

  const visibleAgents = state.agents.slice(0, 3);
  if (visibleAgents.length === 0) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 12px "Segoe UI", sans-serif';
    ctx.fillText('No active agents', aX + aW / 2, aY + 62);
    ctx.fillStyle = '#64748B';
    ctx.font = '10px "Segoe UI", sans-serif';
    ctx.fillText('Connect via MCP or Studio', aX + aW / 2, aY + 82);
  } else {
    visibleAgents.forEach((agent, idx) => {
      const rowY = aY + 30 + idx * 37;
      fillRoundedRect(ctx, aX + 8, rowY, aW - 16, 32, 7, 'rgba(15, 23, 42, 0.72)');
      const col = STATUS_COLORS[agent.status];
      const pulse =
        agent.status === 'thinking' || agent.status === 'coding' || agent.status === 'waiting'
          ? 0.55 + 0.45 * Math.sin(state.tick * 0.45 + idx)
          : 1;

      ctx.fillStyle = hexWithAlpha(col, pulse);
      ctx.beginPath();
      ctx.arc(aX + 19, rowY + 16, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#F8FAFC';
      ctx.font = 'bold 11px "Segoe UI", sans-serif';
      ctx.fillText(truncateText(ctx, agent.name, aW - 84), aX + 29, rowY + 4);

      ctx.fillStyle = '#94A3B8';
      ctx.font = '10px "Segoe UI", sans-serif';
      ctx.fillText(truncateText(ctx, agent.task, aW - 42), aX + 29, rowY + 17);

      ctx.textAlign = 'right';
      ctx.fillStyle = col;
      ctx.font = 'bold 9px "Segoe UI", sans-serif';
      ctx.fillText(agent.status.toUpperCase(), aX + aW - 14, rowY + 5);
    });
  }

  zones.push({
    id: 'home-open-agents',
    x: aX,
    y: aY,
    w: aW,
    h: aH,
    action: 'page',
    payload: 'agents',
  });

  // ---- BOTTOM TELEMETRY + VOLUME STRIP (y = 194..262) ----
  const bY = 194;
  const bH = 68;

  // CPU Sparkline tile
  const tW = 114;
  fillRoundedRect(ctx, SAFE_X, bY, tW, bH, 10, 'rgba(15, 23, 42, 0.85)');
  strokeRoundedRect(ctx, SAFE_X, bY, tW, bH, 10, 'rgba(56, 189, 248, 0.3)', 1);
  drawSparkline(ctx, state.telemetry.cpuHistory, SAFE_X + 6, bY + 26, tW - 12, 34, '#38BDF8', 0.28);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.fillText('CPU', SAFE_X + 10, bY + 8);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#38BDF8';
  ctx.font = 'bold 14px "Segoe UI", sans-serif';
  ctx.fillText(`${state.telemetry.cpuPercent}%`, SAFE_X + tW - 10, bY + 6);
  zones.push({ id: 'home-cpu', x: SAFE_X, y: bY, w: tW, h: bH, action: 'page', payload: 'telemetry' });

  // RAM Sparkline tile
  const rX = SAFE_X + tW + 8;
  fillRoundedRect(ctx, rX, bY, tW, bH, 10, 'rgba(15, 23, 42, 0.85)');
  strokeRoundedRect(ctx, rX, bY, tW, bH, 10, 'rgba(168, 85, 247, 0.3)', 1);
  drawSparkline(ctx, state.telemetry.ramHistory, rX + 6, bY + 26, tW - 12, 34, '#A855F7', 0.28);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.fillText('RAM', rX + 10, bY + 8);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#C084FC';
  ctx.font = 'bold 14px "Segoe UI", sans-serif';
  ctx.fillText(`${state.telemetry.ramPercent}%`, rX + tW - 10, bY + 6);
  zones.push({ id: 'home-ram', x: rX, y: bY, w: tW, h: bH, action: 'page', payload: 'telemetry' });

  // GPU or Volume tile
  const gX = rX + tW + 8;
  const gW = 94;
  fillRoundedRect(ctx, gX, bY, gW, bH, 10, 'rgba(15, 23, 42, 0.85)');
  strokeRoundedRect(ctx, gX, bY, gW, bH, 10, 'rgba(16, 185, 129, 0.3)', 1);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.fillText('GPU', gX + 10, bY + 8);
  ctx.fillStyle = '#34D399';
  ctx.font = 'bold 18px "Segoe UI", sans-serif';
  const gpuLabel = state.telemetry.gpuPercent !== null ? `${state.telemetry.gpuPercent}%` : 'IDLE';
  ctx.fillText(gpuLabel, gX + 10, bY + 26);
  ctx.fillStyle = '#64748B';
  ctx.font = '10px "Segoe UI", sans-serif';
  ctx.fillText(
    state.telemetry.gpuTempC !== null ? `${state.telemetry.gpuTempC}°C` : 'Telemetry',
    gX + 10,
    bY + 49
  );
  zones.push({ id: 'home-gpu', x: gX, y: bY, w: gW, h: bH, action: 'page', payload: 'telemetry' });

  // Volume / Mute tactile tile
  const vX = gX + gW + 8;
  const vW = SAFE_X + SAFE_W - vX;
  const muted = state.telemetry.muted;
  fillRoundedRect(
    ctx,
    vX,
    bY,
    vW,
    bH,
    10,
    muted ? 'rgba(239, 68, 68, 0.22)' : 'rgba(15, 23, 42, 0.85)'
  );
  strokeRoundedRect(
    ctx,
    vX,
    bY,
    vW,
    bH,
    10,
    muted ? '#EF4444' : 'rgba(255,255,255,0.14)',
    1.2
  );
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = muted ? '#FCA5A5' : '#94A3B8';
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.fillText(muted ? 'MUTED' : 'VOL', vX + vW / 2, bY + 8);

  ctx.fillStyle = muted ? '#EF4444' : '#F8FAFC';
  ctx.font = 'bold 20px "Segoe UI", sans-serif';
  ctx.fillText(`${state.telemetry.volume}%`, vX + vW / 2, bY + 25);

  // Mini volume bar
  fillRoundedRect(ctx, vX + 12, bY + 52, vW - 24, 5, 2.5, 'rgba(255,255,255,0.12)');
  fillRoundedRect(
    ctx,
    vX + 12,
    bY + 52,
    ((vW - 24) * state.telemetry.volume) / 100,
    5,
    2.5,
    muted ? '#EF4444' : '#38BDF8'
  );
  zones.push({ id: 'home-mute', x: vX, y: bY, w: vW, h: bH, action: 'toggle-mute' });

  return zones;
}
