# AGENTS.md — Context & Handoff Guide for AI Agents

This file gives any AI coding agent (Antigravity, Claude Code, Codex, Cursor, etc.) full context on **OpenLoupe** (`open-loupedeck`), the hardware discoveries, the user's exact UX preferences, what is already built, and what to work on next (especially on **macOS**).

---

## 1. Project Mission

**OpenLoupe** is an open-source, cross-platform replacement for the discontinued **Loupedeck Live** desktop software, supporting **Windows and macOS** (targeting Loupedeck Live S, Loupedeck Live, Loupedeck CT, and Razer Stream Controller).

Core capabilities:

1. **Direct USB-Serial hardware control** (no legacy Loupedeck app required).
2. **Strict 5×3 tactile key grid** (Stream-Deck-style discrete `90×90` keys) with crisp **Lucide SVG icons**.
3. **Real-time Spotify & Media integration**: live album cover art, playback controls, **Spotify Connect speaker picker (Sonos, MacBook, PC, iPhone)**, and **Spotify volume on the lower rotary dial** when in Spotify/Devices pages.
4. **AI Agent Mission Control**: live status keys for running AI agents + physical tactile **Approve / Reject** takeovers with haptic feedback.
5. **Dual Editing Surface**: both a visual **Companion Web Studio** (`http://localhost:3030`) with drag-to-swap / click-to-edit 5×3 keys AND a built-in **MCP Server** (12 tools, Streamable HTTP at `/mcp` + stdio bridge) so AI agents can programmatically add, edit, or remove keys and pages.
6. **Future roadmap**: v0 is Node.js + TypeScript for rapid iteration across Windows & macOS; the user plans to **migrate to a native app** (Swift/Rust/Tauri) after v0 stabilizes so it runs ultra-smoothly.

---

## 2. Critical Hardware Findings (Verified Live on Loupedeck Live S)

- **Target hardware tested:** Loupedeck Live S (`VID_2EC2`, `PID_0006`, firmware `0.1.4`).
- **Display geometry:**
  - Raw LCD buffer: **`480 × 270` px**, **RGB565 Little-Endian** (`width * height * 2` bytes).
  - **Physical bezel grid:** Visible glass is **`x = 15..465` (`450px` wide) × `y = 0..270` (`270px` tall)**, physically divided into a **5 × 3 grid of 15 discrete `90 × 90` px keys**.
  - Key `slot` (`0..14`, row-major): `x = 15 + (slot % 5) * 90`, `y = Math.floor(slot / 5) * 90`.
  - Inner safe tile rect: `4px` inset on each side (`82 × 82` px) leaving an `8px` dark gutter right underneath every physical divider so **nothing ever gets clipped across key boundaries**.
- **Physical controls on Live S:**
  - **2 Rotary Push Dials:**
    - `knobTL` (top-left): **ALWAYS Master System Volume** (rotate) + **Master Mute/Unmute** (press) on ALL pages.
    - `knobCL` (center-left / lower): Context-sensitive per page (`dial2Mode`):
      - On `spotify` and `devices` pages (`dial2Mode: 'spotify-volume'`): adjusts **Spotify volume** (Spotify Connect / Sonos volume via API, or local `Spotify.exe` Windows per-app mixer / macOS Spotify app volume).
      - On other pages (`dial2Mode: 'brightness'`): adjusts **Deck Brightness**.
      - Press = Play/Pause.
  - **4 Physical RGB Buttons:** numeric IDs `[0, 1, 2, 3]` (`0` = bottom-left round button, `1..3` = right side buttons).
- **USB-Serial WebSocket quirk (IMPORTANT):**
  - Loupedeck Live S speaks a WebSocket protocol tunneled over USB-CDC serial (`COM3` on Windows, `/dev/tty.usbmodem*` on macOS).
  - If the legacy Loupedeck app or a previous process is force-killed without sending the WebSocket close frame `[0x88, 0x80, 0x00, 0x00, 0x00, 0x00]`, the device firmware ignores new HTTP Upgrade handshakes until it receives a close frame.
  - `src/hardware/driver.ts` handles this automatically via `resetStaleSerialSession()` with `sp.drain()` + delay before connecting, and passes `reconnectInterval: 0` to `loupedeck`'s `discover()` so only `LoupedeckDriver` manages retries (avoiding Windows `WriteFileEx: Invalid handle` races).

---

## 3. User's Exact Design Preferences & Feedback

Keep these rules front-and-center when iterating:

1. **STRICT 5×3 Key Grid:** Never render freeform multi-key UI or text that crosses physical key dividers. Every key is its own clean `90×90` tactile panel.
2. **De-"AI Slop" the Visual Design (HIGH PRIORITY NEXT STEP):**
   - The user explicitly noted: _"the ui on the deck is ok a bit too ai slop."_
   - What to improve next: Move away from generic dark-navy + glowing purple/cyan/green SaaS gradients and heavy borders. Shift toward a crisp, intentional, hardware-native aesthetic (e.g., high-contrast matte black `#000000` background so bezels vanish into the hardware, restrained Swiss/Teenage-Engineering/macOS-style typography, clean monochrome + single purposeful accent color per action, bold oversized icons/numbers, minimal clutter per key).
   - **Always show the user a visual preview in a webpage (or rendered PNG) before big UI changes** so they can approve the aesthetic first.
3. **Icons:** Always use clean vector SVGs (`lucide-static` in `src/renderer/icons.ts`), never emoji or Unicode text glyphs that render as missing-glyph tofu boxes.
4. **Spotify workflow:**
   - Must support **Spotify Connect device switching** (e.g., playing on **Sonos** speakers directly from the deck).
   - Lower dial (`knobCL`) controls **Spotify app/device volume** when on the Spotify menu; top dial (`knobTL`) controls **Master Volume + Mute** everywhere.
5. **Customization:** Keep the visual Studio editor (`studio/`) AND the MCP layout tools (`deck_set_key`, `deck_remove_key`, `deck_add_page`, `deck_remove_page`) in 100% sync via `ConfigStore` (`~/.open-loupedeck/config.json`).

---

## 4. Current Status & Next Steps (for macOS Session)

### Working & Verified on Windows

- `npm run typecheck` and `npm run build` pass with 0 errors.
- Direct USB-Serial connection, RGB565 blitting, haptics, and LEDs verified on Loupedeck Live S (`COM3`, FW `0.1.4`).
- 5×3 tactile grid renderer (`src/renderer/grid.ts`) with Lucide SVG icons (`src/renderer/icons.ts`).
- Windows Win32 + WinRT SMTC bridge (`src/platform/windows.ts`) verified for active window, Master Volume/Mute, and `Spotify.exe` per-app volume (`ISimpleAudioVolume`).
- Full Spotify Connect API (`src/services/spotify.ts`): PKCE OAuth, devices list, playback transfer, volume, like, shuffle, repeat, seek.
- Companion Studio (`http://localhost:3030`) with Edit Keys / Live Tap modes, drag-to-swap keys, key inspector, Spotify Connect panel, and Agent Mission Control.
- Built-in MCP Server (12 tools) verified at `http://127.0.0.1:3030/mcp` + stdio bridge at `src/mcp-stdio.ts`.

### Recommended Next Steps on macOS

1. **Test on macOS hardware:** Run `npm install && npm start`, verify `/dev/tty.usbmodem*` auto-discovery, grant macOS Automation permissions for Spotify & System Events in `src/platform/macos.ts`, and verify album art + Spotify app volume + Master volume.
2. **Redesign Deck Visual Theme (Remove "AI Slop" Look):**
   - Pitch 2–3 distinct clean hardware themes in a preview page (e.g., _Matte Hardware Minimal_, _Teenage Engineering / Braun_, _macOS Monochrome Glass_) and apply the user's favorite to `src/renderer/grid.ts` and `studio/`.
3. **Link Spotify PKCE OAuth** in Studio and live-test switching playback to **Sonos** speakers + controlling Sonos volume with the lower dial.
4. **Native v1 Migration Planning:** Once the UX and plugin set feel locked in, port `src/hardware` + `src/platform` + renderer to a native Swift/macOS + Rust/Tauri core for sub-10ms latency and menu-bar/tray residency.
