# macOS Setup & Handoff Checklist

Follow these steps when continuing development on your MacBook:

## 1. Prerequisites

- **Node.js 20 or 22 LTS** (`node -v`) — install via Homebrew (`brew install node@22`) or `nvm`.
- Quit any installed legacy Loupedeck app so it doesn't hold the `/dev/tty.usbmodem*` serial port.

## 2. Clone & Run

```bash
git clone https://github.com/vadi25/open-loupedeck.git
cd open-loupedeck
npm install
npm run test:hw   # Quick smoke test on your Loupedeck Live S
npm start         # Starts daemon + Studio at http://localhost:3030
```

Or simply run `./start-macos.sh`.

## 3. macOS Permissions

On first launch, macOS may prompt for Automation access so `osascript` in `src/platform/macos.ts` can read:

- **System Events** (frontmost app name for Context Auto-Switch)
- **Spotify** (now playing track, artwork URL, play/pause/next/prev, and Spotify app volume)

Approve these under **System Settings → Privacy & Security → Automation**.

## 4. Spotify Connect (Sonos & Speakers) Setup

1. Open [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and create an app.
2. Add Redirect URI: `http://127.0.0.1:3030/api/spotify/callback`
3. Copy the **Client ID**, paste it into Studio (`http://localhost:3030` → Spotify panel), and click **Connect Spotify**.
4. Your **Sonos**, MacBook, PC, and iPhone speakers will immediately appear in the **Devices** page on the Loupedeck — tap any speaker to transfer playback, and twist the **lower dial** to adjust its volume!

## 5. Continuing with an AI Agent on macOS

Point your agent to `AGENTS.md` first — it contains the full hardware findings, your UI/aesthetic preferences (including replacing the current dark-neon look with a cleaner hardware-minimal theme), and the roadmap for migrating to native software after v0.
