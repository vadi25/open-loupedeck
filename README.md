# OpenLoupe

An open-source, cross-platform replacement for the discontinued Loupedeck Live software — built for **Windows & macOS**, with:

- **Direct Hardware Driver (Zero Loupedeck App Required):** Talks directly to **Loupedeck Live S**, **Loupedeck Live**, **Loupedeck CT**, and **Razer Stream Controller** over USB-Serial (`COM*` on Windows, `/dev/tty.usbmodem*` on macOS) with automatic stale-session recovery, RGB565 framebuffer rendering, haptics, swipe gestures, rotary dials, and physical RGB button LEDs.
- **Real-Time Spotify & Media Cover Art:** Renders live album art directly on the continuous `480×270` glass (both as a dashboard hero card and a full-bleed blurred-backdrop Spotify page) — zero-config via Windows Media Session (SMTC) on Windows and AppleScript on macOS, plus optional Spotify Web API (PKCE OAuth) for Like Track & cross-device Spotify Connect.
- **AI Agent Mission Control + Built-In MCP Server:** Watch live status cards for Antigravity, Claude Code, Codex, Cursor, OpenCode, or custom scripts, and let agents pop up physical **APPROVE / REJECT** cards with haptic buzz right on the Loupedeck glass!
- **System Telemetry & Dial HUD:** Real-time CPU, RAM, and GPU sparkline graphs + rotary dial control for Master Volume (press to mute) and Deck Brightness (press for Play/Pause) with floating on-screen HUD overlays.
- **Context-Aware Auto-Switching:** Automatically switches pages & physical button RGB themes based on your active foreground window (with a 1-tap `LOCK / AUTO` toggle on the screen).
- **Live Companion Studio + Virtual Deck (`http://localhost:3030`):** Pixel-accurate browser mirror of your Loupedeck — click the screen, drag to swipe, scroll the virtual dials, edit auto-switch rules, and test agent cards even without hardware plugged in.

---

## Quick Start

### Windows
Make sure the legacy `Loupedeck2.exe` app is closed (it locks the COM port), then run:

```bat
start-windows.cmd
```

Or manually:
```bash
npm install
npm start
```
Then open **http://localhost:3030**.

### macOS (MacBook)
Quit the legacy Loupedeck app if installed, plug in your Loupedeck via USB-C, and run:

```bash
git clone <your-repo-url>
cd open-loupedeck
npm install
chmod +x start-macos.sh
./start-macos.sh
```

> **macOS Permissions:** On first run, macOS may ask to grant **Automation** access (for Spotify & frontmost window detection) in *System Settings → Privacy & Security → Automation*.

---

## Hardware Controls (Loupedeck Live S)

| Control | Action |
|---|---|
| **Dial 1 (Top-Left) Rotate / Press** | Master Volume (`±3%` + HUD) / Mute Toggle |
| **Dial 2 (Center-Left) Rotate / Press** | Deck Brightness (`±5%` + HUD) / Media Play-Pause |
| **Physical Buttons `0 / 1 / 2 / 3`** | Switch to `Home / Spotify / Agents / System` (During Approval: `0` = Reject, `3` = Approve) |
| **Swipe Left / Right on Glass** | Cycle pages smoothly |
| **Tap `AUTO / LOCK` (Top-Right)** | Lock current page or re-enable app-based Auto-Switch |

---

## Connect Your AI Agents (MCP Server)

OpenLoupe includes a built-in **MCP Server** with 6 tools:
- `deck_update_agent` — update live agent status, task, progress bar, tokens, model
- `deck_request_approval` — display a pulsing **APPROVE / REJECT** confirmation card on the physical glass & wait for your tap
- `deck_render_card` — display a custom status/notification card
- `deck_notify` — trigger a haptic buzz + HUD toast
- `deck_set_page` — switch page or physical button LED color
- `deck_get_state` — read current hardware, Spotify track, telemetry, and active agents

### Option 1: Streamable HTTP MCP (Recommended)
```json
{
  "mcpServers": {
    "open-loupedeck": {
      "url": "http://127.0.0.1:3030/mcp"
    }
  }
}
```

### Option 2: Stdio MCP Bridge (Claude Code / Cursor / Antigravity)
```json
{
  "mcpServers": {
    "open-loupedeck": {
      "command": "npx",
      "args": ["tsx", "/path/to/open-loupedeck/src/mcp-stdio.ts"]
    }
  }
}
```

### Option 3: 1-Line HTTP Webhook
```bash
curl -X POST http://127.0.0.1:3030/api/agents/build-bot \
  -H "Content-Type: application/json" \
  -d '{"name":"Build Agent","status":"coding","task":"Compiling native bundle","progress":72}'
```

---

## Architecture (Ready for Native Migration)

```
src/
├── hardware/   # Isolated USB-Serial driver + RGB565 blitter (swap for Rust/Swift later)
├── platform/   # OS bridges: windows.ts (Win32 + WinRT SMTC) & macos.ts (AppleScript)
├── services/   # Spotify/Media, AI Agent Manager, System Telemetry, Context Auto-Switch
├── renderer/   # 480x270 Canvas UI engine + page modules (home, spotify, agents, telemetry, approval)
├── core/       # Central OpenLoupeApp state & hardware event router
├── server/     # Express REST API, WebSocket live frame stream, & Streamable HTTP MCP server
└── mcp-stdio.ts
studio/         # Zero-build companion web UI + Virtual Loupedeck mirror
```

MIT Licensed — hack away!
