import type { SKRSContext2D } from '@napi-rs/canvas';
import type { ActiveWindowInfo, MediaTrack } from '../../types.js';
import {
  ArtworkCache,
  CANVAS_H,
  CANVAS_W,
  SAFE_W,
  SAFE_X,
  drawHeartIcon,
  drawMusicNoteIcon,
  drawPauseIcon,
  drawPlayIcon,
  drawSkipIcon,
  drawTopBar,
  fillRoundedRect,
  formatMs,
  roundRectPath,
  strokeRoundedRect,
  truncateText,
  type TouchZone,
} from '../ui.js';

export function renderSpotifyPage(
  ctx: SKRSContext2D,
  state: {
    media: MediaTrack;
    activeWindow: ActiveWindowInfo;
    pageLocked: boolean;
    spotifyConnected: boolean;
    tick: number;
  },
  artworkCache: ArtworkCache
): TouchZone[] {
  const zones: TouchZone[] = [];
  const { cover, blurredBg } = artworkCache.getCover(
    state.media.artworkDataUrl,
    state.media.artworkHash
  );

  // Full-bleed blurred album artwork backdrop
  if (blurredBg && state.media.title) {
    ctx.drawImage(blurredBg, 0, 0, CANVAS_W, CANVAS_H);
  } else {
    const grad = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
    grad.addColorStop(0, '#071B14');
    grad.addColorStop(0.5, '#0F172A');
    grad.addColorStop(1, '#090D16');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  }

  drawTopBar(ctx, 'spotify', state.pageLocked, state.activeWindow.appName, zones);

  // Crisp large square album cover on the left
  const coverSize = 186;
  const coverX = SAFE_X + 4;
  const coverY = 48;

  if (cover && state.media.title) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    fillRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 14, '#000');
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, coverX, coverY, coverSize, coverSize, 14);
    ctx.clip();
    ctx.drawImage(cover, coverX, coverY, coverSize, coverSize);
    ctx.restore();
    strokeRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 14, 'rgba(255,255,255,0.22)', 1.2);
  } else {
    fillRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 14, 'rgba(29, 185, 84, 0.14)');
    strokeRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 14, 'rgba(29, 185, 84, 0.4)', 1.5);
    drawMusicNoteIcon(ctx, coverX + coverSize / 2, coverY + coverSize / 2, 74, '#1DB954');
  }

  // Tapping the album cover toggles play/pause!
  zones.push({
    id: 'spotify-cover-playpause',
    x: coverX,
    y: coverY,
    w: coverSize,
    h: coverSize,
    action: 'media-playpause',
  });

  // Right side: Track details + live audio visualizer bars + progress + controls
  const infoX = coverX + coverSize + 18;
  const infoW = SAFE_X + SAFE_W - infoX - 4;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // Source badge + animated equalizer bars
  const sourceLabel =
    state.media.source === 'spotify-api'
      ? 'SPOTIFY API'
      : state.media.sourceApp
      ? state.media.sourceApp.replace(/\.exe$/i, '').toUpperCase().slice(0, 14)
      : 'MEDIA';

  ctx.fillStyle = '#1DB954';
  ctx.font = 'bold 11px "Segoe UI", sans-serif';
  ctx.fillText(sourceLabel, infoX, coverY + 4);

  if (state.media.isPlaying) {
    for (let i = 0; i < 4; i++) {
      const h = 4 + Math.abs(Math.sin(state.tick * 0.55 + i * 1.3)) * 10;
      fillRoundedRect(ctx, infoX + infoW - 24 + i * 6, coverY + 14 - h, 3.5, h, 1.5, '#1DB954');
    }
  }

  // Song Title
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 21px "Segoe UI", sans-serif';
  ctx.fillText(
    truncateText(ctx, state.media.title || 'Play Music', infoW),
    infoX,
    coverY + 26
  );

  // Artist
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 15px "Segoe UI", sans-serif';
  ctx.fillText(
    truncateText(ctx, state.media.artist || 'Open Spotify on your PC', infoW),
    infoX,
    coverY + 56
  );

  // Album
  ctx.fillStyle = '#94A3B8';
  ctx.font = '12px "Segoe UI", sans-serif';
  ctx.fillText(
    truncateText(ctx, state.media.album || 'Real-time cover art ready', infoW),
    infoX,
    coverY + 80
  );

  // Progress bar + timestamps
  const barY = coverY + 112;
  fillRoundedRect(ctx, infoX, barY, infoW, 6, 3, 'rgba(255,255,255,0.18)');
  const ratio =
    state.media.durationMs > 0
      ? Math.max(0, Math.min(1, state.media.positionMs / state.media.durationMs))
      : 0;
  if (ratio > 0) {
    fillRoundedRect(ctx, infoX, barY, Math.max(6, infoW * ratio), 6, 3, '#1DB954');
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(infoX + Math.max(6, infoW * ratio), barY + 3, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 11px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(formatMs(state.media.positionMs), infoX, barY + 12);
  ctx.textAlign = 'right';
  ctx.fillText(formatMs(state.media.durationMs), infoX + infoW, barY + 12);

  // Tactile Transport Buttons row
  const ctrlY = coverY + 144;
  const ctrlH = 44;
  const buttons: Array<{ icon: 'prev' | 'playpause' | 'next' | 'like'; action: string; primary?: boolean; active?: boolean }> = [
    { icon: 'prev', action: 'media-prev' },
    { icon: 'playpause', action: 'media-playpause', primary: true },
    { icon: 'next', action: 'media-next' },
  ];
  if (state.spotifyConnected) {
    buttons.push({ icon: 'like', action: 'media-like', active: state.media.isLiked });
  }

  const gap = 8;
  const btnW = (infoW - gap * (buttons.length - 1)) / buttons.length;
  buttons.forEach((b, idx) => {
    const bx = infoX + idx * (btnW + gap);
    fillRoundedRect(
      ctx,
      bx,
      ctrlY,
      btnW,
      ctrlH,
      10,
      b.primary
        ? '#1DB954'
        : b.active
        ? 'rgba(29, 185, 84, 0.35)'
        : 'rgba(255,255,255,0.14)'
    );
    const col = b.primary ? '#052E16' : b.active ? '#4ADE80' : '#FFFFFF';
    const cx = bx + btnW / 2;
    const cy = ctrlY + ctrlH / 2;
    if (b.icon === 'prev') drawSkipIcon(ctx, cx, cy, 17, 'prev', col);
    else if (b.icon === 'next') drawSkipIcon(ctx, cx, cy, 17, 'next', col);
    else if (b.icon === 'like') drawHeartIcon(ctx, cx, cy, 18, Boolean(b.active), col);
    else if (state.media.isPlaying) drawPauseIcon(ctx, cx, cy, 17, col);
    else drawPlayIcon(ctx, cx, cy, 17, col);

    zones.push({
      id: `spotify-${b.action}`,
      x: bx,
      y: ctrlY,
      w: btnW,
      h: ctrlH,
      action: b.action,
    });
  });

  // Subtle dial hint footer
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = 'rgba(203, 213, 225, 0.55)';
  ctx.font = '10px "Segoe UI", sans-serif';
  ctx.fillText('DIAL 1: VOLUME / PRESS MUTE   •   DIAL 2: BRIGHTNESS   •   SWIPE: SWITCH PAGE', CANVAS_W / 2, CANVAS_H - 6);

  return zones;
}
