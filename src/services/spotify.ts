import crypto from "node:crypto";
import type { ConfigStore } from "../config/store.js";
import type { PlatformBridge } from "../platform/types.js";
import type { MediaTrack, SpotifyDevice } from "../types.js";

const SPOTIFY_SCOPES = [
  "user-read-currently-playing",
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-library-read",
  "user-library-modify",
].join(" ");

export class SpotifyMediaService {
  private pollTimer: NodeJS.Timeout | null = null;
  private devicePollTick = 0;
  private pkceVerifier: string | null = null;
  private spotifyTrack: MediaTrack | null = null;
  private devices: SpotifyDevice[] = [];
  private lastArtworkUrl = "";
  private cachedSpotifyArt: string | undefined;
  private currentTrackId: string | null = null;

  constructor(
    private readonly configStore: ConfigStore,
    private readonly platform: PlatformBridge,
    private readonly serverPort: number,
  ) {}

  public start(): void {
    this.pollTimer = setInterval(() => {
      void this.pollSpotifyApi();
      this.devicePollTick++;
      if (this.devicePollTick % 4 === 0) {
        void this.refreshDevices();
      }
    }, 2500);
    void this.pollSpotifyApi();
    void this.refreshDevices();
  }

  public stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  public isSpotifyConnected(): boolean {
    return Boolean(this.configStore.get().spotifyTokens?.accessToken);
  }

  public getRedirectUri(): string {
    return `http://127.0.0.1:${this.serverPort}/api/spotify/callback`;
  }

  public createAuthUrl(clientId?: string): string {
    const cid = (clientId ?? this.configStore.get().spotifyClientId).trim();
    if (!cid) {
      throw new Error("Set your Spotify Client ID first in Studio -> Spotify");
    }
    if (clientId && clientId !== this.configStore.get().spotifyClientId) {
      this.configStore.update({ spotifyClientId: cid });
    }

    const verifier = crypto.randomBytes(48).toString("base64url");
    this.pkceVerifier = verifier;
    const challenge = crypto
      .createHash("sha256")
      .update(verifier)
      .digest("base64url");

    const params = new URLSearchParams({
      response_type: "code",
      client_id: cid,
      scope: SPOTIFY_SCOPES,
      redirect_uri: this.getRedirectUri(),
      code_challenge_method: "S256",
      code_challenge: challenge,
    });
    return `https://accounts.spotify.com/authorize?${params.toString()}`;
  }

  public async handleOAuthCallback(code: string): Promise<void> {
    const cid = this.configStore.get().spotifyClientId.trim();
    if (!cid || !this.pkceVerifier) {
      throw new Error("Missing Spotify Client ID or PKCE verifier");
    }
    const body = new URLSearchParams({
      client_id: cid,
      grant_type: "authorization_code",
      code,
      redirect_uri: this.getRedirectUri(),
      code_verifier: this.pkceVerifier,
    });
    const res = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new Error(
        `Spotify token exchange failed: ${res.status} ${await res.text()}`,
      );
    }
    const json = (await res.json()) as any;
    this.configStore.update({
      spotifyTokens: {
        accessToken: json.access_token,
        refreshToken: json.refresh_token,
        expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 - 30_000,
      },
    });
    await Promise.all([this.pollSpotifyApi(), this.refreshDevices()]);
  }

  public disconnectSpotify(): void {
    this.spotifyTrack = null;
    this.devices = [];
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
        grant_type: "refresh_token",
        refresh_token: tokens.refreshToken,
      });
      const res = await fetch("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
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

  public async refreshDevices(): Promise<SpotifyDevice[]> {
    const token = await this.getValidToken();
    if (!token) return this.devices;
    try {
      const res = await fetch("https://api.spotify.com/v1/me/player/devices", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return this.devices;
      const json = (await res.json()) as any;
      const list = Array.isArray(json.devices) ? json.devices : [];
      this.devices = list
        .filter((d: any) => d && d.id)
        .map((d: any) => ({
          id: String(d.id),
          name: String(d.name || "Speaker"),
          type: String(d.type || "Speaker"),
          isActive: Boolean(d.is_active),
          volumePercent:
            typeof d.volume_percent === "number" ? d.volume_percent : null,
          supportsVolume: d.supports_volume !== false,
        }));
    } catch {
      // keep cached device list
    }
    return this.devices;
  }

  public getDevices(): SpotifyDevice[] {
    return this.devices;
  }

  public async transferPlayback(deviceId: string): Promise<boolean> {
    const token = await this.getValidToken();
    if (!token) return false;
    try {
      const res = await fetch("https://api.spotify.com/v1/me/player", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ device_ids: [deviceId], play: true }),
      });
      if (res.ok || res.status === 204) {
        this.devices = this.devices.map((d) => ({
          ...d,
          isActive: d.id === deviceId,
        }));
        setTimeout(() => {
          void this.pollSpotifyApi();
          void this.refreshDevices();
        }, 450);
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  }

  private async pollSpotifyApi(): Promise<void> {
    const token = await this.getValidToken();
    if (!token) return;

    try {
      const res = await fetch("https://api.spotify.com/v1/me/player", {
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
        item.album?.images?.[1]?.url || item.album?.images?.[0]?.url || "";
      if (artUrl && artUrl !== this.lastArtworkUrl) {
        this.lastArtworkUrl = artUrl;
        this.cachedSpotifyArt = await this.fetchDataUrl(artUrl);
      }

      this.currentTrackId = item.id || null;
      const artists = Array.isArray(item.artists)
        ? item.artists.map((a: any) => a.name).join(", ")
        : "";

      const devVol =
        typeof data.device?.volume_percent === "number"
          ? data.device.volume_percent
          : (this.platform.getSpotifyAppVolume() ?? 80);

      this.spotifyTrack = {
        isPlaying: Boolean(data.is_playing),
        title: item.name || "",
        artist: artists,
        album: item.album?.name || "",
        source: "spotify-api",
        sourceApp: data.device?.name || "Spotify",
        deviceName: data.device?.name || undefined,
        deviceId: data.device?.id || undefined,
        positionMs: Number(data.progress_ms) || 0,
        durationMs: Number(item.duration_ms) || 0,
        artworkDataUrl: this.cachedSpotifyArt,
        artworkHash: item.id || `${item.name}|${artists}`,
        shuffle: Boolean(data.shuffle_state),
        repeatState: data.repeat_state || "off",
        spotifyVolume: devVol,
        isLiked:
          this.spotifyTrack?.artworkHash ===
          (item.id || `${item.name}|${artists}`)
            ? this.spotifyTrack?.isLiked
            : undefined,
        updatedAt: Date.now(),
      };
    } catch {
      // keep cached track
    }
  }

  private async fetchDataUrl(url: string): Promise<string | undefined> {
    try {
      const res = await fetch(url);
      if (!res.ok) return undefined;
      const mime = res.headers.get("content-type") || "image/jpeg";
      const buf = Buffer.from(await res.arrayBuffer());
      return `data:${mime};base64,${buf.toString("base64")}`;
    } catch {
      return undefined;
    }
  }

  public getTrack(): MediaTrack {
    const base = this.spotifyTrack ?? this.platform.getMedia();
    const spotVol =
      this.spotifyTrack?.spotifyVolume ??
      this.platform.getSpotifyAppVolume() ??
      base.spotifyVolume ??
      80;

    if (!base.title) {
      return { ...base, spotifyVolume: spotVol };
    }

    const elapsed = base.isPlaying
      ? Math.max(0, Date.now() - base.updatedAt)
      : 0;
    const positionMs =
      base.durationMs > 0
        ? Math.min(base.durationMs, base.positionMs + elapsed)
        : base.positionMs + elapsed;

    return {
      ...base,
      positionMs,
      spotifyVolume: spotVol,
    };
  }

  public async setSpotifyVolume(percent: number): Promise<number> {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    const token = await this.getValidToken();
    const activeDev = this.devices.find((d) => d.isActive);

    // If Spotify Web API is active (especially on Sonos / remote speaker!), control via Spotify API
    if (
      token &&
      this.spotifyTrack &&
      (!activeDev || activeDev.supportsVolume)
    ) {
      try {
        const res = await fetch(
          `https://api.spotify.com/v1/me/player/volume?volume_percent=${clamped}`,
          { method: "PUT", headers: { Authorization: `Bearer ${token}` } },
        );
        if (res.ok || res.status === 204) {
          this.spotifyTrack.spotifyVolume = clamped;
          if (activeDev) activeDev.volumePercent = clamped;
          return clamped;
        }
      } catch {
        // fall through to local app mixer
      }
    }

    // Local Windows Spotify.exe per-app audio session OR macOS Spotify sound volume
    const appVol = await this.platform.setSpotifyAppVolume(clamped);
    if (this.spotifyTrack) this.spotifyTrack.spotifyVolume = appVol ?? clamped;
    return appVol ?? clamped;
  }

  public async stepSpotifyVolume(delta: number): Promise<number> {
    const cur = this.getTrack().spotifyVolume ?? 80;
    return this.setSpotifyVolume(cur + delta);
  }

  public async playPause(): Promise<void> {
    const token = await this.getValidToken();
    if (token && this.spotifyTrack) {
      const endpoint = this.spotifyTrack.isPlaying ? "pause" : "play";
      const res = await fetch(
        `https://api.spotify.com/v1/me/player/${endpoint}`,
        {
          method: "PUT",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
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
      const res = await fetch("https://api.spotify.com/v1/me/player/next", {
        method: "POST",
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
      const res = await fetch("https://api.spotify.com/v1/me/player/previous", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok || res.status === 204) {
        setTimeout(() => void this.pollSpotifyApi(), 350);
        return;
      }
    }
    await this.platform.mediaPrevious();
  }

  public async seekRelative(deltaSec: number): Promise<void> {
    const token = await this.getValidToken();
    if (!token || !this.spotifyTrack) return;
    const cur = this.getTrack().positionMs;
    const nextMs = Math.max(
      0,
      Math.min(
        this.spotifyTrack.durationMs || cur + 15000,
        cur + deltaSec * 1000,
      ),
    );
    await fetch(
      `https://api.spotify.com/v1/me/player/seek?position_ms=${Math.round(nextMs)}`,
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    this.spotifyTrack.positionMs = nextMs;
    this.spotifyTrack.updatedAt = Date.now();
  }

  public async toggleShuffle(): Promise<boolean | null> {
    const token = await this.getValidToken();
    if (!token || !this.spotifyTrack) return null;
    const next = !this.spotifyTrack.shuffle;
    const res = await fetch(
      `https://api.spotify.com/v1/me/player/shuffle?state=${next}`,
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (res.ok || res.status === 204) {
      this.spotifyTrack.shuffle = next;
      return next;
    }
    return null;
  }

  public async cycleRepeat(): Promise<"off" | "context" | "track" | null> {
    const token = await this.getValidToken();
    if (!token || !this.spotifyTrack) return null;
    const order: Array<"off" | "context" | "track"> = [
      "off",
      "context",
      "track",
    ];
    const cur = this.spotifyTrack.repeatState || "off";
    const next = order[(order.indexOf(cur) + 1) % order.length];
    const res = await fetch(
      `https://api.spotify.com/v1/me/player/repeat?state=${next}`,
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (res.ok || res.status === 204) {
      this.spotifyTrack.repeatState = next;
      return next;
    }
    return null;
  }

  public async toggleLike(): Promise<boolean | null> {
    const token = await this.getValidToken();
    if (!token || !this.currentTrackId) return null;
    try {
      const checkRes = await fetch(
        `https://api.spotify.com/v1/me/tracks/contains?ids=${this.currentTrackId}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!checkRes.ok) return null;
      const [isSaved] = (await checkRes.json()) as boolean[];
      await fetch(
        `https://api.spotify.com/v1/me/tracks?ids=${this.currentTrackId}`,
        {
          method: isSaved ? "DELETE" : "PUT",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (this.spotifyTrack) this.spotifyTrack.isLiked = !isSaved;
      return !isSaved;
    } catch {
      return null;
    }
  }
}
