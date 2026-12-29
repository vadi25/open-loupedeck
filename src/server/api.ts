import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import type { OpenLoupeApp } from "../core/app.js";
import type { HardwareEvent, KeySlotConfig, PageId } from "../types.js";
import { mountMcpEndpoint } from "./mcp.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_DIR = path.resolve(__dirname, "../../studio");

export function createStudioServer(app: OpenLoupeApp): {
  server: http.Server;
  start: () => Promise<void>;
  stop: () => Promise<void>;
} {
  const expressApp = express();
  expressApp.use(express.json({ limit: "4mb" }));

  // Serve Companion Studio web UI
  expressApp.use(express.static(STUDIO_DIR));

  // Mount Streamable HTTP MCP Server at /mcp
  mountMcpEndpoint(expressApp, app);

  // ---- Core State & Frame ----
  expressApp.get("/api/state", (_req, res) => {
    res.json(app.getSnapshot());
  });

  expressApp.get("/api/frame.png", (_req, res) => {
    const b64 = app.getLatestPngBase64();
    const buf = Buffer.from(b64, "base64");
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "no-store");
    res.send(buf);
  });

  // ---- Layout Editor API (Studio + MCP stdio) ----
  expressApp.get("/api/layout", (_req, res) => {
    res.json({
      activePage: app.getSnapshot().activePage,
      pages: app.configStore.get().pages,
    });
  });

  expressApp.post("/api/layout/pages", (req, res) => {
    const { id, name, ledColor, dial2Mode, keys } = req.body ?? {};
    if (!id || !name) {
      res.status(400).json({ error: "id and name required" });
      return;
    }
    const page = app.upsertPage({
      id: String(id)
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, "-"),
      name: String(name),
      ledColor,
      dial2Mode,
      keys,
    });
    res.json({ ok: true, page });
  });

  expressApp.delete("/api/layout/pages/:pageId", (req, res) => {
    const ok = app.removePage(req.params.pageId);
    res.json({ ok });
  });

  expressApp.put("/api/layout/pages/:pageId/keys/:slot", (req, res) => {
    const slot = Number(req.params.slot);
    const key = req.body as KeySlotConfig;
    const updated = app.setKeySlot(req.params.pageId, slot, key);
    if (!updated) {
      res.status(404).json({ error: "Page or slot not found" });
      return;
    }
    res.json({ ok: true, page: updated });
  });

  expressApp.delete("/api/layout/pages/:pageId/keys/:slot", (req, res) => {
    const slot = Number(req.params.slot);
    const updated = app.setKeySlot(req.params.pageId, slot, { kind: "empty" });
    res.json({ ok: Boolean(updated), page: updated });
  });

  expressApp.post("/api/layout/pages/:pageId/swap", (req, res) => {
    const { fromSlot, toSlot } = req.body ?? {};
    const updated = app.swapKeySlots(
      req.params.pageId,
      Number(fromSlot),
      Number(toSlot),
    );
    res.json({ ok: Boolean(updated), page: updated });
  });

  expressApp.post("/api/layout/reset", (_req, res) => {
    const pages = app.resetPages();
    res.json({ ok: true, pages });
  });

  // ---- Navigation, Brightness, LED, Audio ----
  expressApp.post("/api/page", async (req, res) => {
    const page = req.body?.page as PageId;
    await app.setPage(page);
    res.json({ ok: true, activePage: page });
  });

  expressApp.post("/api/brightness", async (req, res) => {
    const val = Number(req.body?.brightness);
    const applied = await app.setBrightness(Number.isFinite(val) ? val : 0.85);
    res.json({ ok: true, brightness: applied });
  });

  expressApp.post("/api/led", async (req, res) => {
    const { id, color } = req.body ?? {};
    if (id === undefined || !color) {
      res.status(400).json({ error: "id and color required" });
      return;
    }
    await app.setButtonLed(id, color);
    res.json({ ok: true });
  });

  expressApp.post("/api/volume", async (req, res) => {
    const { volume, delta, toggleMute } = req.body ?? {};
    if (toggleMute) {
      const out = await app.platform.toggleMute();
      app.emitState();
      res.json({ ok: true, ...out });
      return;
    }
    if (typeof delta === "number") {
      const out = await app.platform.stepVolume(delta);
      app.emitState();
      res.json({ ok: true, ...out });
      return;
    }
    if (typeof volume === "number") {
      const out = await app.platform.setVolume(volume);
      app.emitState();
      res.json({ ok: true, ...out });
      return;
    }
    res.json({ ok: true, ...app.platform.getVolume() });
  });

  expressApp.post("/api/spotify/volume", async (req, res) => {
    const { volume, delta } = req.body ?? {};
    if (typeof delta === "number") {
      const out = await app.spotify.stepSpotifyVolume(delta);
      app.emitState();
      res.json({ ok: true, spotifyVolume: out });
      return;
    }
    if (typeof volume === "number") {
      const out = await app.spotify.setSpotifyVolume(volume);
      app.emitState();
      res.json({ ok: true, spotifyVolume: out });
      return;
    }
    res.json({ ok: true, spotifyVolume: app.spotify.getTrack().spotifyVolume });
  });

  expressApp.get("/api/spotify/devices", async (_req, res) => {
    const devices = await app.spotify.refreshDevices();
    app.renderNow();
    app.emitState();
    res.json({ ok: true, devices });
  });

  expressApp.post("/api/spotify/transfer", async (req, res) => {
    const { deviceId, query } = req.body ?? {};
    const devices = await app.spotify.refreshDevices();
    let targetId = deviceId as string | undefined;
    if (!targetId && query) {
      const q = String(query).toLowerCase();
      targetId = devices.find(
        (d) => d.id === query || d.name.toLowerCase().includes(q),
      )?.id;
    }
    if (!targetId) {
      res
        .status(404)
        .json({ ok: false, error: "Spotify device not found", devices });
      return;
    }
    const ok = await app.spotify.transferPlayback(targetId);
    app.renderNow();
    app.emitState();
    res.json({ ok, deviceId: targetId, devices: app.spotify.getDevices() });
  });

  expressApp.post("/api/media/:action", async (req, res) => {
    const action = req.params.action;
    if (action === "playpause") await app.spotify.playPause();
    else if (action === "next") await app.spotify.next();
    else if (action === "prev") await app.spotify.previous();
    else if (action === "like") await app.spotify.toggleLike();
    else if (action === "shuffle") await app.spotify.toggleShuffle();
    else if (action === "repeat") await app.spotify.cycleRepeat();
    app.renderNow();
    app.emitState();
    res.json({ ok: true });
  });

  // Spotify PKCE OAuth flow
  expressApp.post("/api/spotify/auth-url", (req, res) => {
    try {
      const url = app.spotify.createAuthUrl(req.body?.clientId);
      res.json({ ok: true, url, redirectUri: app.spotify.getRedirectUri() });
    } catch (err: any) {
      res
        .status(400)
        .json({ error: err?.message ?? "Failed to build Spotify auth URL" });
    }
  });

  expressApp.get("/api/spotify/callback", async (req, res) => {
    const code = String(req.query.code || "");
    if (!code) {
      res.status(400).send("Missing OAuth code from Spotify.");
      return;
    }
    try {
      await app.spotify.handleOAuthCallback(code);
      app.renderNow();
      app.emitState();
      res.send(
        `<html><body style="background:#0b1020;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh"><div><h2 style="color:#1DB954">Spotify Connected to OpenLoupe!</h2><p>Your Sonos &amp; Spotify Connect devices are now live on your Loupedeck.</p><script>setTimeout(()=>window.close(),1200)</script></div></body></html>`,
      );
    } catch (err: any) {
      res.status(500).send(`Spotify OAuth error: ${err?.message}`);
    }
  });

  expressApp.post("/api/spotify/disconnect", (_req, res) => {
    app.spotify.disconnectSpotify();
    app.renderNow();
    app.emitState();
    res.json({ ok: true });
  });

  // ---- Agents REST / Webhook API ----
  expressApp.get("/api/agents", (_req, res) => {
    res.json({
      agents: app.agents.getAgents(),
      pendingApproval: app.agents.getPendingApproval(),
    });
  });

  expressApp.post("/api/agents/:id", (req, res) => {
    const id = req.params.id;
    const body = req.body ?? {};
    const agent = app.agents.upsertAgent({
      id,
      name: body.name,
      provider: body.provider,
      status: body.status || "running",
      task: body.task || "Working...",
      detail: body.detail,
      progress: body.progress,
      tokens: body.tokens,
      model: body.model,
      source: body.source === "mcp" ? "mcp" : "api",
    });
    res.json({ ok: true, agent });
  });

  expressApp.delete("/api/agents/:id", (req, res) => {
    const ok = app.agents.removeAgent(req.params.id);
    res.json({ ok });
  });

  expressApp.post("/api/agents/approval", async (req, res) => {
    const body = req.body ?? {};
    const { request, decision } = app.agents.requestApproval({
      agentId: body.agentId || "api-agent",
      agentName: body.agentName || "AI Agent",
      title: body.title || "Confirm Action?",
      description:
        body.description || "Tap Approve or Reject on your Loupedeck.",
      timeoutSec: body.timeoutSec ?? 120,
    });
    if (body.async === true) {
      res.json({ ok: true, request });
      return;
    }
    const result = await decision;
    res.json({ ok: true, approvalId: request.id, decision: result });
  });

  expressApp.post("/api/agents/approval/resolve", (req, res) => {
    const decision =
      req.body?.decision === "approved" ? "approved" : "rejected";
    const resolved = app.agents.resolvePendingApproval(
      decision,
      req.body?.approvalId,
    );
    res.json({ ok: Boolean(resolved), resolved });
  });

  expressApp.post("/api/card", async (req, res) => {
    const card = app.agents.setCustomCard(req.body ?? { title: "Notice" });
    await app.vibrate("short");
    res.json({ ok: true, card });
  });

  expressApp.post("/api/notify", async (req, res) => {
    const { title, subtitle, haptic, accentColor } = req.body ?? {};
    await app.vibrate(haptic || "medium");
    app.showHud({
      kind: "toast",
      title: title || "OpenLoupe",
      subtitle,
      accentColor: accentColor || "#8B5CF6",
      durationMs: 2200,
    });
    res.json({ ok: true });
  });

  expressApp.post("/api/config", (req, res) => {
    const updated = app.updateConfig(req.body ?? {});
    const { spotifyTokens: _omit, ...safe } = updated;
    res.json({ ok: true, config: safe });
  });

  const server = http.createServer(expressApp);
  const wss = new WebSocketServer({ server, path: "/ws" });

  const broadcast = (payload: string) => {
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  };

  app.on("frame", (pngBase64: string) => {
    if (wss.clients.size > 0) {
      broadcast(JSON.stringify({ type: "frame", data: pngBase64 }));
    }
  });

  app.on("state", (snapshot) => {
    if (wss.clients.size > 0) {
      broadcast(JSON.stringify({ type: "state", data: snapshot }));
    }
  });

  wss.on("connection", (ws) => {
    ws.send(JSON.stringify({ type: "state", data: app.getSnapshot() }));
    ws.send(JSON.stringify({ type: "frame", data: app.getLatestPngBase64() }));

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "virtual-event" && msg.event) {
          app.driver.injectVirtualEvent(msg.event as HardwareEvent);
        } else if (msg.type === "press-slot" && typeof msg.slot === "number") {
          void app.handleKeySlotPress(msg.slot);
        }
      } catch {
        // ignore malformed messages
      }
    });
  });

  return {
    server,
    start: () =>
      new Promise<void>((resolve) => {
        server.listen(app.serverPort, "127.0.0.1", () => {
          console.log(
            `[studio] Companion Studio ready at http://localhost:${app.serverPort}`,
          );
          console.log(
            `[mcp]    Streamable HTTP MCP endpoint at http://localhost:${app.serverPort}/mcp`,
          );
          resolve();
        });
      }),
    stop: () =>
      new Promise<void>((resolve) => {
        wss.close(() => {
          server.close(() => resolve());
        });
      }),
  };
}
