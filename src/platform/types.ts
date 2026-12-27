import type { ActiveWindowInfo, MediaTrack } from '../types.js';

export interface VolumeInfo {
  volume: number; // 0..100
  muted: boolean;
}

export interface PlatformBridge {
  start(): Promise<void>;
  stop(): Promise<void>;
  getActiveWindow(): ActiveWindowInfo;
  getMedia(): MediaTrack;
  getVolume(): VolumeInfo;
  setVolume(percent: number): Promise<VolumeInfo>;
  stepVolume(delta: number): Promise<VolumeInfo>;
  toggleMute(): Promise<VolumeInfo>;
  getSpotifyAppVolume(): number | null;
  setSpotifyAppVolume(percent: number): Promise<number | null>;
  stepSpotifyAppVolume(delta: number): Promise<number | null>;
  mediaPlayPause(): Promise<void>;
  mediaNext(): Promise<void>;
  mediaPrevious(): Promise<void>;
  focusApp(appNameOrTitle: string): Promise<boolean>;
}
