export type BuiltinPageId = 'home' | 'spotify' | 'devices' | 'agents' | 'telemetry';
export type PageId = string;

export type AgentStatus =
  | 'idle'
  | 'thinking'
  | 'coding'
  | 'running'
  | 'waiting'
  | 'done'
  | 'error';

export type KeyKind =
  | 'empty'
  | 'album-art'
  | 'now-playing'
  | 'media-progress'
  | 'media-playpause'
  | 'media-next'
  | 'media-prev'
  | 'media-like'
  | 'media-shuffle'
  | 'media-repeat'
  | 'media-seek'
  | 'spotify-device-active'
  | 'spotify-device-slot'
  | 'spotify-devices-refresh'
  | 'spotify-vol'
  | 'spotify-vol-step'
  | 'agent-slot'
  | 'agents-summary'
  | 'agents-clear'
  | 'agents-test-approval'
  | 'mcp-status'
  | 'telemetry-cpu'
  | 'telemetry-ram'
  | 'telemetry-gpu'
  | 'clock'
  | 'active-app'
  | 'volume-mute'
  | 'volume-step'
  | 'brightness-step'
  | 'auto-lock'
  | 'haptics-toggle'
  | 'nav-page'
  | 'open-url'
  | 'run-command'
  | 'webhook';

export interface KeySlotConfig {
  kind: KeyKind;
  label?: string;
  subtitle?: string;
  /** Any Lucide icon slug (e.g. "play", "speaker", "bot", "terminal", "rocket", "home") */
  icon?: string;
  /** Hex accent color like "#1DB954" or "#8B5CF6" */
  color?: string;
  /** Extra action parameters (e.g. { page: "spotify" }, { delta: 15 }, { index: 0 }, { url: "..." }, { command: "..." }) */
  params?: Record<string, any>;
}

export interface DeckPageConfig {
  id: PageId;
  name: string;
  ledColor: string;
  dial2Mode: 'brightness' | 'spotify-volume';
  /** Exactly 15 keys for the 5x3 Loupedeck Live S grid (row-major: 0..4 row 0, 5..9 row 1, 10..14 row 2) */
  keys: KeySlotConfig[];
}

export interface SpotifyDevice {
  id: string;
  name: string;
  type: string; // Computer, Speaker, Smartphone, CastAudio, AVR, TV, etc.
  isActive: boolean;
  volumePercent: number | null;
  supportsVolume: boolean;
}

export interface AgentInfo {
  id: string;
  name: string;
  provider?: string;
  status: AgentStatus;
  task: string;
  detail?: string;
  progress?: number;
  tokens?: number;
  model?: string;
  updatedAt: number;
  source: 'mcp' | 'api' | 'process';
}

export interface ApprovalRequest {
  id: string;
  agentId: string;
  agentName: string;
  title: string;
  description: string;
  createdAt: number;
  expiresAt?: number;
}

export interface CustomCard {
  id: string;
  title: string;
  subtitle?: string;
  body?: string;
  accentColor?: string;
  progress?: number;
  expiresAt?: number;
}

export interface MediaTrack {
  isPlaying: boolean;
  title: string;
  artist: string;
  album: string;
  source: 'smtc' | 'applescript' | 'spotify-api' | 'none';
  sourceApp?: string;
  positionMs: number;
  durationMs: number;
  artworkDataUrl?: string;
  artworkHash?: string;
  accentColor?: string;
  isLiked?: boolean;
  shuffle?: boolean;
  repeatState?: 'off' | 'track' | 'context';
  deviceName?: string;
  deviceId?: string;
  spotifyVolume: number; // 0..100 (Spotify Connect device volume OR Spotify.exe app mixer volume)
  updatedAt: number;
}

export interface TelemetrySnapshot {
  cpuPercent: number;
  ramPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  gpuPercent: number | null;
  gpuTempC: number | null;
  gpuName: string | null;
  cpuHistory: number[];
  ramHistory: number[];
  gpuHistory: number[];
  volume: number;
  muted: boolean;
  spotifyAppVolume: number | null;
  uptimeSec: number;
  updatedAt: number;
}

export interface ActiveWindowInfo {
  appName: string;
  title: string;
  pid: number;
  updatedAt: number;
}

export interface AutoSwitchRule {
  id: string;
  pattern: string;
  page: PageId;
  ledColor?: string;
  enabled: boolean;
}

export interface HudOverlay {
  kind: 'volume' | 'spotify-volume' | 'brightness' | 'toast' | 'agent-alert';
  title: string;
  subtitle?: string;
  value?: number;
  accentColor: string;
  expiresAt: number;
}

export interface DeviceInfo {
  connected: boolean;
  mode: 'hardware' | 'virtual';
  model: string;
  productId?: string;
  serialPath?: string;
  width: number;
  height: number;
  cols: number;
  rows: number;
  dials: string[];
  buttons: string[];
}

export interface OpenLoupeConfig {
  brightness: number;
  hapticsEnabled: boolean;
  autoSwitchEnabled: boolean;
  autoSwitchRules: AutoSwitchRule[];
  spotifyClientId: string;
  spotifyTokens?: {
    accessToken: string;
    refreshToken?: string;
    expiresAt: number;
  };
  defaultPage: PageId;
  pages: DeckPageConfig[];
}

export interface DeckSnapshot {
  device: DeviceInfo;
  activePage: PageId;
  pageLocked: boolean;
  brightness: number;
  hapticsEnabled: boolean;
  autoSwitchEnabled: boolean;
  activeWindow: ActiveWindowInfo;
  media: MediaTrack;
  spotifyDevices: SpotifyDevice[];
  telemetry: TelemetrySnapshot;
  agents: AgentInfo[];
  pendingApproval: ApprovalRequest | null;
  customCard: CustomCard | null;
  ledColors: Record<string, string>;
  pages: DeckPageConfig[];
  config: Omit<OpenLoupeConfig, 'spotifyTokens'> & { spotifyConnected: boolean };
  platform: NodeJS.Platform;
  serverPort: number;
}

export type HardwareEvent =
  | { type: 'connect'; device: DeviceInfo }
  | { type: 'disconnect' }
  | { type: 'down'; id: string }
  | { type: 'up'; id: string }
  | { type: 'rotate'; id: string; delta: number }
  | { type: 'touchstart'; x: number; y: number; keyIndex?: number }
  | { type: 'touchmove'; x: number; y: number }
  | { type: 'touchend'; x: number; y: number };
