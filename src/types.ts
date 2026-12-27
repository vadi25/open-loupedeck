export type PageId = 'home' | 'spotify' | 'agents' | 'telemetry';

export type AgentStatus =
  | 'idle'
  | 'thinking'
  | 'coding'
  | 'running'
  | 'waiting'
  | 'done'
  | 'error';

export interface AgentInfo {
  id: string;
  name: string;
  provider?: string; // e.g., 'antigravity', 'claude-code', 'codex', 'cursor', 'custom'
  status: AgentStatus;
  task: string;
  detail?: string;
  progress?: number; // 0..100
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
  artworkDataUrl?: string; // data:image/jpeg;base64,... or png
  artworkHash?: string;
  accentColor?: string;
  isLiked?: boolean;
  shuffle?: boolean;
  volume?: number; // 0..100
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
  pattern: string; // regex or substring matched against appName or title
  page: PageId;
  ledColor?: string;
  enabled: boolean;
}

export interface HudOverlay {
  kind: 'volume' | 'brightness' | 'toast' | 'agent-alert';
  title: string;
  subtitle?: string;
  value?: number; // 0..100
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
  brightness: number; // 0..1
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
  telemetry: TelemetrySnapshot;
  agents: AgentInfo[];
  pendingApproval: ApprovalRequest | null;
  customCard: CustomCard | null;
  ledColors: Record<string, string>;
  config: Omit<OpenLoupeConfig, 'spotifyTokens'> & { spotifyConnected: boolean };
  platform: NodeJS.Platform;
  serverPort: number;
}

export interface TouchPoint {
  x: number;
  y: number;
  id: number;
  keyIndex?: number;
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
