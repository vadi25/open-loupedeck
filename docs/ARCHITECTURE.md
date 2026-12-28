# OpenLoupe Architecture

## Directory Map

```text
open-loupedeck/
├── AGENTS.md                 # AI agent context, hardware notes, user preferences & roadmap
├── README.md                 # Quickstart for Windows & macOS, MCP config, hardware controls
├── docs/
│   ├── ARCHITECTURE.md       # This file — system architecture, APIs, MCP & data flow
│   └── MACOS_HANDOFF.md      # Step-by-step macOS setup & verification checklist
├── start-windows.cmd         # One-click Windows launcher (kills Loupedeck2.exe, opens Studio)
├── start-macos.sh            # One-click macOS launcher
├── src/
│   ├── index.ts              # Daemon bootstrap (starts Studio/API server, then OpenLoupeApp)
│   ├── types.ts              # Shared TypeScript interfaces (DeckPageConfig, KeySlotConfig, etc.)
│   ├── loupedeck.d.ts        # Type declarations for `loupedeck` npm driver
│   ├── mcp-stdio.ts          # Standalone stdio MCP bridge proxying to http://127.0.0.1:3030
│   ├── config/
│   │   ├── defaults.ts       # Default 5x3 pages (home, spotify, devices, agents, telemetry)
│   │   └── store.ts          # Persistent JSON config (~/.open-loupedeck/config.json)
│   ├── core/
│   │   └── app.ts            # Central OpenLoupeApp controller (events, dials, touch slots, LEDs)
│   ├── hardware/
│   │   ├── driver.ts         # Cross-platform Loupedeck driver + WS close reset + RGB565 blitter
│   │   ├── profiles.ts       # Device geometry profiles (Live S, Live, CT, Razer)
│   │   └── test-device.ts    # Standalone hardware smoke test (`npm run test:hw`)
│   ├── platform/
│   │   ├── types.ts          # PlatformBridge interface
│   │   ├── index.ts          # OS router (win32 -> windows.ts, darwin -> macos.ts)
│   │   ├── windows.ts        # Persistent PS/C# bridge (Win32 window, CoreAudio master + Spotify.exe per-app vol, WinRT SMTC)
│   │   └── macos.ts          # macOS AppleScript bridge (Spotify, frontmost app, master & Spotify volume)
│   ├── services/
│   │   ├── spotify.ts        # Zero-config OS media + Spotify Web API PKCE OAuth + Connect Devices (Sonos)
│   │   ├── agents.ts         # AI Agent registry, local process watcher, interactive Approval promises
│   │   ├── telemetry.ts      # CPU, RAM, GPU usage & rolling sparkline history via systeminformation
│   │   └── context.ts        # Active window regex -> auto page switch engine
│   ├── renderer/
│   │   ├── engine.ts         # @napi-rs/canvas 480x270 renderer + icon warmup + PNG encoder
│   │   ├── grid.ts           # Strict 5x3 (15x 90x90px) tactile key renderer + Approval grid + Center HUD
│   │   ├── icons.ts          # Cached Lucide SVG icon colorizer/rasterizer (`lucide-static`)
│   │   └── ui.ts             # Canvas primitives, sparklines, ArtworkCache
│   └── server/
│       ├── api.ts            # Express REST API + WebSocket live frame/state stream (`/ws`)
│       └── mcp.ts            # Streamable HTTP MCP Server mounted at `/mcp` (12 tools)
└── studio/
    ├── index.html            # Companion Studio UI (5x3 Key Editor + Virtual Deck + Spotify + Agents)
    ├── styles.css            # Studio styling
    ├── app.js                # WebSocket live mirror, drag-to-swap keys, key inspector, Spotify/MCP panels
    └── preview.html          # Standalone interactive 5x3 mockup preview page (`/preview.html`)
```

---

## Data Flow

1. **Hardware Input → Action:**
   `Loupedeck Live S (USB Serial)` → `LoupedeckDriver` → `OpenLoupeApp.handleHardwareEvent()` → maps `(x, y)` to key slot `0..14` via `hitTestKeySlot()` → executes configured `KeySlotConfig` action (or routes dial rotations to Master Vol / Spotify Vol / Brightness).
2. **Render Pipeline (~8 FPS + immediate on input):**
   `OpenLoupeApp.renderNow()` → `DeckRenderer.render()` → `renderPageGrid()` draws all 15 `82×82` padded key cells onto a `480×270` `@napi-rs/canvas` → converts RGBA to **RGB565 LE** (`rgbaToRgb565LE()`) → pushes via `LoupedeckDriver.pushFrameRGBA()` (coalesced so serial never stalls) AND broadcasts PNG frames over `/ws` to Companion Studio.
3. **Dual Configuration (Studio + MCP):**
   Both Studio (`PUT /api/layout/pages/:pageId/keys/:slot`) and MCP (`deck_set_key`, `deck_remove_key`, `deck_add_page`, `deck_remove_page`) mutate `ConfigStore`, persist to `~/.open-loupedeck/config.json`, immediately re-render the physical glass, and push updated state over WebSocket.

---

## Built-In MCP Tools (12 Total)

Available at **`POST http://127.0.0.1:3030/mcp`** (Streamable HTTP) or via **`npx tsx src/mcp-stdio.ts`** (stdio):

| Tool                    | Purpose                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------ |
| `deck_list_layout`      | Inspect all 5×3 pages, 15 key slots per page, and Spotify Connect devices                                    |
| `deck_set_key`          | Add/edit any key slot (`0..14`) with `kind`, `label`, `subtitle`, Lucide `icon`, `color`, `params`           |
| `deck_remove_key`       | Clear any key slot (`0..14`) back to `empty`                                                                 |
| `deck_add_page`         | Create or update a custom 5×3 page (`ledColor`, `dial2Mode`)                                                 |
| `deck_remove_page`      | Delete a custom page                                                                                         |
| `deck_spotify_devices`  | List Spotify Connect speakers (Sonos, PC, MacBook) or transfer playback by name/ID                           |
| `deck_update_agent`     | Push/update a live AI agent status key (`idle`, `thinking`, `coding`, `running`, `waiting`, `done`, `error`) |
| `deck_request_approval` | Take over the Loupedeck grid with a tactile Approve/Reject confirmation + haptic buzz; resolves when tapped  |
| `deck_render_card`      | Show a temporary status/notification card across the center keys                                             |
| `deck_notify`           | Trigger haptic vibration + center-key HUD toast                                                              |
| `deck_set_page`         | Switch active page or customize physical RGB button LED colors (`0..3`)                                      |
| `deck_get_state`        | Read full device, Spotify, telemetry, and agent state                                                        |

---

## REST & WebSocket Endpoints (`http://127.0.0.1:3030`)

- `GET /api/state` — Full `DeckSnapshot` JSON
- `GET /api/frame.png` — Current rendered `480×270` PNG frame
- `GET /api/layout` — All pages & key slots
- `POST /api/layout/pages` / `DELETE /api/layout/pages/:pageId`
- `PUT /api/layout/pages/:pageId/keys/:slot` / `DELETE /api/layout/pages/:pageId/keys/:slot`
- `POST /api/layout/pages/:pageId/swap` — Swap two key slots (`{ fromSlot, toSlot }`)
- `POST /api/layout/reset` — Reset default 5×3 layouts
- `GET /api/spotify/devices` / `POST /api/spotify/transfer` / `POST /api/spotify/volume`
- `POST /api/spotify/auth-url` / `GET /api/spotify/callback` / `POST /api/spotify/disconnect`
- `POST /api/agents/:id` / `DELETE /api/agents/:id` / `POST /api/agents/approval` / `POST /api/agents/approval/resolve`
- `WS /ws` — Streams `{ type: 'frame', data: base64Png }` and `{ type: 'state', data: DeckSnapshot }`; accepts `{ type: 'press-slot', slot }` and `{ type: 'virtual-event', event }`.
