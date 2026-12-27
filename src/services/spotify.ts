import crypto from 'node:crypto';
import type { ConfigStore } from '../config/store.js';
import type { PlatformBridge } from '../platform/types.js';
import type { MediaTrack } from '../types.js';

const SPOTIFY_SCOPES = [
  'user-read-currently-playing',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-library-read',
  'user-library-modify',
].join(' ');

export class SpotifyMediaService {
  private pollTimer: NodeJS.Timeout | null = null;
  private pkceVerifier: string | null = null;
  private spotifyTrack: MediaTrack | null = null;
  private lastArtworkUrl = '';
  private cachedSpotifyArt: string | undefined;
  private currentTrackId: string | null = null;

  constructor(
    private readonly configStore: ConfigStore,
    private readonly platform: PlatformBridge,
    private readonly serverPort: number
  ) {}

  public start(): void {
    this.pollTimer = setInterval(() => {
      void this.pollSpotifyApi();
    }, 2500);
    void this.pollSpotifyApi();
  }

  public stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  public isSpotifyConnected(): boolean {
    const tokens = this.configStore.get().spotifyTokens;
    return Boolean(tokens?.accessToken);
  }

  public getRedirectUri(): string {
    return `http://127.0.0.1:${this.serverPort}/api/spotify/callback`;
  }

  public createAuthUrl(clientId?: string): string {
    const cid = (clientId ?? this.configStore.get().spotifyClientId).trim();
    if (!cid) {
      throw new Error('Set your Spotify Client ID first in Studio -> Spotify');
    }
    if (clientId && clientId !== this.configStore.get().spotifyClientId) {
      this.configStore.update({ spotifyClientId: cid });
    }

    const verifier = crypto.randomBytes(48).toString('base64url');
    this.pkceVerifier = verifier;
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: cid,
      scope: SPOTIFY_SCOPES,
      redirect_uri: this.getRedirectUri(),
      code_challenge_method: 'S256',
      code_challenge: challenge,
    });
    return `https://accounts.spotify.com/authorize?${params.toString()}`;
  }

  public async handleOAuthCallback(code: string): Promise<void> {
    const cid = this.configStore.get().spotifyClientId.trim();
    if (!cid || !this.pkceVerifier) {
      throw new Error('Missing Spotify Client ID or PKCE verifier');
    }
    const body = new URLSearchParams({
      client_id: cid,
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.getRedirectUri(),
      code_verifier: this.pkceVerifier,
    });
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new Error(`Spotify token exchange failed: ${res.status} ${await res.text()}`);
    }
    const json = (await res.json()) as any;
    this.configStore.update({
      spotifyTokens: {
        accessToken: json.access_token,
        refreshToken: json.refresh_token,
        expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 - 30_000,
      },
    });
    await this.pollSpotifyApi();
  }

  public disconnectSpotify(): void {
    this.spotifyTrack = null;
    this.configStore.update({ spotifyTokens: undefined });
  }

  private async getValidToken(): Promise<string | null> {
    const cfg = this.configStore.get();
    const tokens = cfg.spotifyTokens;
    if (!tokens?.accessToken) return null;

    if (Date.now() < tokens.expiresAt) {
      return tokens.accessToken;
    }

    if (!tokens.refreshToken || !cfg.spotifyClientId) return null;
    try {
      const body = new URLSearchParams({
        client_id: cfg.spotifyClientId,
        grant_type: 'refresh_token',
        refresh_token: tokens.refreshToken,
      });
      const res = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as any;
      this.configStore.update({
        spotifyTokens: {
          accessToken: json.access_token,
          refreshToken: json.refresh_token ?? tokens.refreshToken,
          expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 - 30_000,
        },
      });
      return json.access_token;
    } catch {
      return null;
    }
  }

  private async pollSpotifyApi(): Promise<void> {
    const token = await this.getValidToken();
    if (!token) return;

    try {
      const res = await fetch('https://api.spotify.com/v1/me/player', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 204) {
        this.spotifyTrack = null;
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as any;
      const item = data?.item;
      if (!item) return;

      const artUrl: string =
        item.album?.images?.[1]?.url || item.album?.images?.[0]?.url || '';
      if (artUrl && artUrl !== this.lastArtworkUrl) {
        this.lastArtworkUrl = artUrl;
        this.cachedSpotifyArt = await this.fetchDataUrl(artUrl);
      }

      this.currentTrackId = item.id || null;
      const artists = Array.isArray(item.artists)
        ? item.artists.map((a: any) => a.name).join(', ')
        : '';

      this.spotifyTrack = {
        isPlaying: Boolean(data.is_playing),
        title: item.name || '',
        artist: artists,
        album: item.album?.name || '',
        source: 'spotify-api',
        sourceApp: data.device?.name || 'Spotify',
        positionMs: Number(data.progress_ms) || 0,
        durationMs: Number(item.duration_ms) || 0,
        artworkDataUrl: this.cachedSpotifyArt,
        artworkHash: item.id || `${item.name}|${artists}`,
        shuffle: Boolean(data.shuffle_state),
        volume: typeof data.device?.volume_percent === 'number' ? data.device.volume_percent : undefined,
        updatedAt: Date.now(),
      };
    } catch {
      // keep existing state on transient network error
    }
  }

  private async fetchDataUrl(url: string): Promise<string | undefined> {
    try {
      const res = await fetch(url);
      if (!res.ok) return undefined;
      const mime = res.headers.get('content-type') || 'image/jpeg';
      const buf = Buffer.from(await res.arrayBuffer());
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      return undefined;
    }
  }

  /** Returns the richest available live MediaTrack (Spotify API if active, else OS SMTC / AppleScript) */
  public getTrack(): MediaTrack {
    const base = this.spotifyTrack ?? this.platform.getMedia();
    if (!base.title) return base;

    // Smooth real-time position interpolation between polls
    const elapsed = base.isPlaying ? Math.max(0, Date.now() - base.updatedAt) : 0;
    const positionMs =
      base.durationMs > 0
        ? Math.min(base.durationMs, base.positionMs + elapsed)
        : base.positionMs + elapsed;

    return {
      ...base,
      positionMs,
    };
  }

  public async playPause(): Promise<void> {
    const token = await this.getValidToken();
    if (token && this.spotifyTrack) {
      const endpoint = this.spotifyTrack.isPlaying ? 'pause' : 'play';
      const res = await fetch(`https://api.spotify.com/v1/me/player/${endpoint}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok || res.status === 204) {
        this.spotifyTrack.isPlaying = !this.spotifyTrack.isPlaying;
        this.spotifyTrack.updatedAt = Date.now();
        return;
      }
    }
    await this.platform.mediaPlayPause();
  }

  public async next(): Promise<void> {
    const token = await this.getValidToken();
    if (token && this.spotifyTrack) {
      const res = await fetch('https://api.spotify.com/v1/me/player/next', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok || res.status === 204) {
        setTimeout(() => void this.pollSpotifyApi(), 350);
        return;
      }
    }
    await this.platform.mediaNext();
  }

  public async previous(): Promise<void> {
    const token = await this.getValidToken();
    if (token && this.spotifyTrack) {
      const res = await fetch('https://api.spotify.com/v1/me/player/previous', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok || res.status === 204) {
        setTimeout(() => void this.pollSpotifyApi(), 350);
        return;
      }
    }
    await this.platform.mediaPrevious();
  }

  public async toggleLike(): Promise<boolean | null> {
    const token = await this.getValidToken();
    if (!token || !this.currentTrackId) return null;
    try {
      const checkRes = await fetch(
        `https://api.spotify.com/v1/me/tracks/contains?ids=${this.currentTrackId}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!checkRes.ok) return null;
      const [isSaved] = (await checkRes.json()) as boolean[];
      await fetch(`https://api.spotify.com/v1/me/tracks?ids=${this.currentTrackId}`, {
        method: isSaved ? 'DELETE' : 'PUT',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (this.spotifyTrack) this.spotifyTrack.isLiked = !isSaved;
      return !isSaved;
    } catch {
      return null;
    }
  }
}
