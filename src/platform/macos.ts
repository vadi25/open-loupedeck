import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ActiveWindowInfo, MediaTrack } from "../types.js";
import type { PlatformBridge, VolumeInfo } from "./types.js";

const execFileAsync = promisify(execFile);

async function runAppleScript(script: string): Promise<string> {
  if (process.platform !== "darwin") return "";
  try {
    const { stdout } = await execFileAsync("osascript", ["-e", script], {
      timeout: 2500,
    });
    return stdout.trim();
  } catch {
    return "";
  }
}

export class MacOSPlatformBridge implements PlatformBridge {
  private pollTimer: NodeJS.Timeout | null = null;
  private activeWindow: ActiveWindowInfo = {
    appName: "",
    title: "",
    pid: 0,
    updatedAt: Date.now(),
  };
  private volume: VolumeInfo = { volume: 50, muted: false };
  private spotifyAppVolume: number | null = null;
  private media: MediaTrack = {
    isPlaying: false,
    title: "",
    artist: "",
    album: "",
    source: "none",
    positionMs: 0,
    durationMs: 0,
    spotifyVolume: 80,
    updatedAt: Date.now(),
  };
  private lastArtworkUrl = "";
  private cachedArtworkDataUrl: string | undefined;

  public async start(): Promise<void> {
    if (process.platform !== "darwin") return;
    await this.poll();
    this.pollTimer = setInterval(() => {
      void this.poll();
    }, 1200);
  }

  private async poll(): Promise<void> {
    const now = Date.now();

    // 1. Active frontmost application & window title
    const appOut = await runAppleScript(`
      tell application "System Events"
        set frontApp to first application process whose frontmost is true
        set appName to name of frontApp
        set winTitle to ""
        try
          set winTitle to name of front window of frontApp
        end try
        return appName & "|||" & winTitle
      end tell
    `);
    if (appOut) {
      const [appName, title] = appOut.split("|||");
      this.activeWindow = {
        appName: appName || "",
        title: title || "",
        pid: 0,
        updatedAt: now,
      };
    }

    // 2. Volume & mute
    const volOut = await runAppleScript(
      `set v to get volume settings\nreturn (output volume of v as string) & "," & (output muted of v as string)`,
    );
    if (volOut) {
      const [v, m] = volOut.split(",");
      this.volume = {
        volume: Math.max(0, Math.min(100, Number(v) || 50)),
        muted: m === "true",
      };
    }

    // 3. Spotify desktop now playing + artwork URL
    const spotOut = await runAppleScript(`
      if application "Spotify" is running then
        tell application "Spotify"
          if player state is stopped then return ""
          set tName to name of current track
          set tArtist to artist of current track
          set tAlbum to album of current track
          set tArt to artwork url of current track
          set tDur to duration of current track
          set tPos to (player position * 1000) as integer
          set tState to player state as string
          set tVol to sound volume as integer
          return tState & "|||" & tName & "|||" & tArtist & "|||" & tAlbum & "|||" & tArt & "|||" & tPos & "|||" & tDur & "|||" & tVol
        end tell
      end if
      return ""
    `);

    if (spotOut) {
      const [state, title, artist, album, artUrl, posMs, durMs, spotVol] =
        spotOut.split("|||");
      if (artUrl && artUrl !== this.lastArtworkUrl) {
        this.lastArtworkUrl = artUrl;
        this.cachedArtworkDataUrl = await this.fetchImageAsDataUrl(artUrl);
      }
      const sv = Number(spotVol);
      if (Number.isFinite(sv))
        this.spotifyAppVolume = Math.max(0, Math.min(100, sv));
      this.media = {
        isPlaying: state === "playing",
        title: title || "",
        artist: artist || "",
        album: album || "",
        source: "applescript",
        sourceApp: "Spotify",
        positionMs: Number(posMs) || 0,
        durationMs: Number(durMs) || 0,
        artworkDataUrl: this.cachedArtworkDataUrl,
        artworkHash: `${title}|${artist}|${album}`,
        spotifyVolume: this.spotifyAppVolume ?? 80,
        updatedAt: now,
      };
    }
  }

  private async fetchImageAsDataUrl(url: string): Promise<string | undefined> {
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

  public getActiveWindow(): ActiveWindowInfo {
    return this.activeWindow;
  }

  public getMedia(): MediaTrack {
    return this.media;
  }

  public getVolume(): VolumeInfo {
    return this.volume;
  }

  public async setVolume(percent: number): Promise<VolumeInfo> {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    this.volume = { ...this.volume, volume: clamped };
    await runAppleScript(`set volume output volume ${clamped}`);
    return this.volume;
  }

  public async stepVolume(delta: number): Promise<VolumeInfo> {
    return this.setVolume(this.volume.volume + delta);
  }

  public async toggleMute(): Promise<VolumeInfo> {
    const next = !this.volume.muted;
    this.volume = { ...this.volume, muted: next };
    await runAppleScript(`set volume output muted ${next ? "true" : "false"}`);
    return this.volume;
  }

  public getSpotifyAppVolume(): number | null {
    return this.spotifyAppVolume;
  }

  public async setSpotifyAppVolume(percent: number): Promise<number | null> {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    this.spotifyAppVolume = clamped;
    await runAppleScript(
      `if application "Spotify" is running then tell application "Spotify" to set sound volume to ${clamped}`,
    );
    return clamped;
  }

  public async stepSpotifyAppVolume(delta: number): Promise<number | null> {
    const cur = this.spotifyAppVolume ?? 80;
    return this.setSpotifyAppVolume(cur + delta);
  }

  public async mediaPlayPause(): Promise<void> {
    await runAppleScript(
      `if application "Spotify" is running then tell application "Spotify" to playpause`,
    );
  }

  public async mediaNext(): Promise<void> {
    await runAppleScript(
      `if application "Spotify" is running then tell application "Spotify" to next track`,
    );
  }

  public async mediaPrevious(): Promise<void> {
    await runAppleScript(
      `if application "Spotify" is running then tell application "Spotify" to previous track`,
    );
  }

  public async focusApp(appNameOrTitle: string): Promise<boolean> {
    const safe = appNameOrTitle.replace(/"/g, "");
    await runAppleScript(`tell application "${safe}" to activate`);
    return true;
  }

  public async stop(): Promise<void> {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
