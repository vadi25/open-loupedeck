import type { DeckPageConfig, KeySlotConfig } from "../types.js";

export function padKeys15(keys: KeySlotConfig[]): KeySlotConfig[] {
  const out = keys.slice(0, 15).map((k) => ({ ...k }));
  while (out.length < 15) {
    out.push({ kind: "empty" });
  }
  return out;
}

export function createDefaultPages(): DeckPageConfig[] {
  return [
    {
      id: "home",
      name: "Home",
      ledColor: "#8B5CF6",
      dial2Mode: "brightness",
      keys: padKeys15([
        // Row 0: Spotify quick strip
        { kind: "album-art", params: { tapPage: "spotify" } },
        { kind: "now-playing", params: { tapPage: "spotify" } },
        { kind: "media-playpause", color: "#1DB954" },
        { kind: "media-next", label: "Next", icon: "skip-forward" },
        { kind: "spotify-device-active", color: "#1DB954" },
        // Row 1: AI Agents quick strip
        { kind: "agent-slot", params: { index: 0 } },
        { kind: "agent-slot", params: { index: 1 } },
        { kind: "agent-slot", params: { index: 2 } },
        {
          kind: "agents-summary",
          label: "Agents",
          icon: "bot",
          color: "#A855F7",
        },
        {
          kind: "agents-test-approval",
          label: "Approval",
          icon: "shield-alert",
          color: "#F59E0B",
        },
        // Row 2: Telemetry + Audio + Lock
        { kind: "telemetry-cpu", color: "#38BDF8" },
        { kind: "telemetry-ram", color: "#A855F7" },
        { kind: "telemetry-gpu", color: "#10B981" },
        { kind: "volume-mute", color: "#38BDF8" },
        { kind: "auto-lock", color: "#F59E0B" },
      ]),
    },
    {
      id: "spotify",
      name: "Spotify",
      ledColor: "#1DB954",
      dial2Mode: "spotify-volume",
      keys: padKeys15([
        // Row 0: Cover art, Track info, Progress, Active Speaker (Sonos), Spotify Vol
        { kind: "album-art", params: { tapAction: "playpause" } },
        { kind: "now-playing" },
        { kind: "media-progress", color: "#1DB954" },
        { kind: "spotify-device-active", color: "#1DB954" },
        { kind: "spotify-vol", color: "#38BDF8" },
        // Row 1: Main transport + Like + Shuffle
        { kind: "media-prev", label: "Prev", icon: "skip-back" },
        { kind: "media-playpause", color: "#1DB954" },
        { kind: "media-next", label: "Next", icon: "skip-forward" },
        { kind: "media-like", label: "Like", icon: "heart", color: "#1DB954" },
        {
          kind: "media-shuffle",
          label: "Shuffle",
          icon: "shuffle",
          color: "#1DB954",
        },
        // Row 2: Devices Picker, Repeat, Seek -15s / +15s, Home
        {
          kind: "nav-page",
          label: "Devices",
          subtitle: "Sonos & All",
          icon: "speaker",
          color: "#1DB954",
          params: { page: "devices" },
        },
        {
          kind: "media-repeat",
          label: "Repeat",
          icon: "repeat",
          color: "#1DB954",
        },
        {
          kind: "media-seek",
          label: "-15s",
          icon: "rotate-ccw",
          params: { deltaSec: -15 },
        },
        {
          kind: "media-seek",
          label: "+15s",
          icon: "rotate-cw",
          params: { deltaSec: 15 },
        },
        {
          kind: "nav-page",
          label: "Home",
          icon: "home",
          color: "#64748B",
          params: { page: "home" },
        },
      ]),
    },
    {
      id: "devices",
      name: "Spotify Devices",
      ledColor: "#10B981",
      dial2Mode: "spotify-volume",
      keys: padKeys15([
        // Rows 0..1: 10 dynamic Spotify Connect speakers (Sonos, PC, MacBook, iPhone...)
        { kind: "spotify-device-slot", params: { index: 0 } },
        { kind: "spotify-device-slot", params: { index: 1 } },
        { kind: "spotify-device-slot", params: { index: 2 } },
        { kind: "spotify-device-slot", params: { index: 3 } },
        { kind: "spotify-device-slot", params: { index: 4 } },
        { kind: "spotify-device-slot", params: { index: 5 } },
        { kind: "spotify-device-slot", params: { index: 6 } },
        { kind: "spotify-device-slot", params: { index: 7 } },
        { kind: "spotify-device-slot", params: { index: 8 } },
        { kind: "spotify-device-slot", params: { index: 9 } },
        // Row 2: Controls
        {
          kind: "nav-page",
          label: "Back",
          icon: "arrow-left",
          color: "#94A3B8",
          params: { page: "spotify" },
        },
        {
          kind: "spotify-devices-refresh",
          label: "Refresh",
          icon: "refresh-cw",
          color: "#38BDF8",
        },
        { kind: "media-playpause", color: "#1DB954" },
        { kind: "spotify-vol", color: "#38BDF8" },
        {
          kind: "nav-page",
          label: "Home",
          icon: "home",
          color: "#64748B",
          params: { page: "home" },
        },
      ]),
    },
    {
      id: "agents",
      name: "AI Agents",
      ledColor: "#A855F7",
      dial2Mode: "brightness",
      keys: padKeys15([
        // Rows 0..1: 10 Live Agent Slots
        { kind: "agent-slot", params: { index: 0 } },
        { kind: "agent-slot", params: { index: 1 } },
        { kind: "agent-slot", params: { index: 2 } },
        { kind: "agent-slot", params: { index: 3 } },
        { kind: "agent-slot", params: { index: 4 } },
        { kind: "agent-slot", params: { index: 5 } },
        { kind: "agent-slot", params: { index: 6 } },
        { kind: "agent-slot", params: { index: 7 } },
        { kind: "agent-slot", params: { index: 8 } },
        { kind: "agent-slot", params: { index: 9 } },
        // Row 2: Actions
        {
          kind: "nav-page",
          label: "Home",
          icon: "home",
          color: "#64748B",
          params: { page: "home" },
        },
        {
          kind: "agents-clear",
          label: "Clear Done",
          icon: "trash-2",
          color: "#EF4444",
        },
        {
          kind: "agents-test-approval",
          label: "Test Appr",
          icon: "shield-alert",
          color: "#F59E0B",
        },
        {
          kind: "mcp-status",
          label: "MCP Ready",
          icon: "plug-zap",
          color: "#A855F7",
        },
        { kind: "auto-lock", color: "#F59E0B" },
      ]),
    },
    {
      id: "telemetry",
      name: "System & Mixer",
      ledColor: "#06B6D4",
      dial2Mode: "brightness",
      keys: padKeys15([
        // Row 0: Telemetry
        { kind: "telemetry-cpu", color: "#38BDF8" },
        { kind: "telemetry-ram", color: "#A855F7" },
        { kind: "telemetry-gpu", color: "#10B981" },
        { kind: "clock", color: "#E2E8F0" },
        { kind: "active-app", color: "#93C5FD" },
        // Row 1: Audio Mixer (Master + Spotify)
        {
          kind: "volume-step",
          label: "Vol -10",
          icon: "volume-1",
          params: { delta: -10 },
        },
        { kind: "volume-mute", color: "#38BDF8" },
        {
          kind: "volume-step",
          label: "Vol +10",
          icon: "volume-2",
          params: { delta: 10 },
        },
        {
          kind: "spotify-vol-step",
          label: "Spot -10",
          icon: "music",
          color: "#1DB954",
          params: { delta: -10 },
        },
        {
          kind: "spotify-vol-step",
          label: "Spot +10",
          icon: "music",
          color: "#1DB954",
          params: { delta: 10 },
        },
        // Row 2: Deck controls
        {
          kind: "nav-page",
          label: "Home",
          icon: "home",
          color: "#64748B",
          params: { page: "home" },
        },
        {
          kind: "brightness-step",
          label: "Dim -15",
          icon: "sun-dim",
          color: "#F59E0B",
          params: { delta: -0.15 },
        },
        {
          kind: "brightness-step",
          label: "Bright +15",
          icon: "sun",
          color: "#F59E0B",
          params: { delta: 0.15 },
        },
        { kind: "auto-lock", color: "#34D399" },
        { kind: "haptics-toggle", color: "#C084FC" },
      ]),
    },
  ];
}
