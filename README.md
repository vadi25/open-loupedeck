# OpenLoupe

An open-source, cross-platform replacement for the discontinued **Loupedeck Live** software — built for **Windows & macOS**, featuring a strict **5×3 tactile key grid**, **Lucide SVG icons**, **real-time Spotify + Sonos speaker switching**, **AI Agent Mission Control**, a visual **5×3 Web Studio editor**, and a built-in **MCP Server** (12 tools).

> **For AI Agents & Contributors:** Read [AGENTS.md](./AGENTS.md) and [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for hardware protocol notes, design principles, and roadmap.

---

## Features

- **Direct Hardware Driver (Zero Legacy App Required):** Connects directly to **Loupedeck Live S** (`VID 0x2EC2 / PID 0x0006`), **Loupedeck Live**, **Loupedeck CT**, and **Razer Stream Controller** over USB-Serial (`COM*` on Windows, `/dev/tty.usbmodem*` on macOS) with automatic stale-session WS-close recovery, RGB565 rendering, haptics, and physical RGB button LEDs.
- **Strict 5×3 Tactile Key Grid + Lucide SVG Icons:** Every widget and action renders cleanly inside its own `90×90` physical key cell (`x = 15..465` on Live S) using crisp official Lucide SVGs (`lucide-static`) — zero text or buttons split across physical dividers.
- **Spotify Real-Time Cover Art + Sonos / Connect Device Picker:**
  - Live album art inside key #1, playback controls, progress, Like, Shuffle, Repeat, and ±15s Seek.
  - Dedicated **Spotify Devices** page showing all Spotify Connect speakers (**Sonos**, PC, MacBook, iPhone) — tap a key to transfer playback immediately.
  - **Context-Aware Lower Dial:** Top dial (`knobTL`) is always **Master Volume + Mute** on all pages; Lower dial (`knobCL`) automatically controls **Spotify Volume** (Sonos/Connect volume via API or local `Spotify.exe` / macOS Spotify app volume) when on Spotify/Devices pages, and Deck Brightness elsewhere.
- **AI Agent Mission Control + Tactile Approvals:** Monitor live AI agents (Antigravity, Claude Code, Codex, Cursor, OpenCode, or custom scripts) and answer physical **APPROVE / REJECT** confirmation prompts with haptic alerts right on the Loupedeck glass.
- **Editable 5×3 Companion Studio (`http://localhost:3030`):** Live pixel mirror with aligned 5×3 physical grid overlay — switch between **Edit Keys** (click any key to edit kind/label/Lucide icon/color/action, drag-and-drop to swap, add/delete pages) and **Live Tap** mode.
- **Built-In MCP Server (12 Tools):** Let AI agents programmatically **add/modify/remove keys and pages**, switch Sonos speakers, update agent status keys, trigger haptics, and request physical approvals.

---

## Quick Start

### Windows

Close legacy `Loupedeck2.exe` (it locks the COM port), then run:

```bat
start-windows.cmd
```

Or:

```bash
npm install
npm start
```

### macOS (MacBook)

See [docs/MACOS_HANDOFF.md](./docs/MACOS_HANDOFF.md), or run:

```bash
npm install
chmod +x start-macos.sh
./start-macos.sh
```

Open **http://localhost:3030** for Companion Studio.

---

## Hardware Controls (Loupedeck Live S)

| Control                                  | Action                                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Top Dial (`knobTL`) Rotate / Press**   | Master System Volume / Master Mute (all pages)                                                    |
| **Lower Dial (`knobCL`) Rotate / Press** | **Spotify Volume** (on Spotify & Devices pages) or **Deck Brightness** (other pages) / Play-Pause |
| **Physical Buttons `0 / 1 / 2 / 3`**     | Jump to `Home / Spotify / Agents / System` (During Approval: `0` = Reject, `3` = Approve)         |
| **Swipe Left / Right**                   | Cycle 5×3 pages                                                                                   |

---

## MCP Configuration

### Streamable HTTP (Recommended)

```json
{
  "mcpServers": {
    "open-loupedeck": {
      "url": "http://127.0.0.1:3030/mcp"
    }
  }
}
```

### Stdio Bridge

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

---

## License

MIT
