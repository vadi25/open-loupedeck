import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Express, Request, Response } from "express";
import { z } from "zod";
import type { OpenLoupeApp } from "../core/app.js";
import type { KeyKind } from "../types.js";

const KEY_KINDS = [
  "empty",
  "album-art",
  "now-playing",
  "media-progress",
  "media-playpause",
  "media-next",
  "media-prev",
  "media-like",
  "media-shuffle",
  "media-repeat",
  "media-seek",
  "spotify-device-active",
  "spotify-device-slot",
  "spotify-devices-refresh",
  "spotify-vol",
  "spotify-vol-step",
  "agent-slot",
  "agents-summary",
  "agents-clear",
  "agents-test-approval",
  "mcp-status",
  "telemetry-cpu",
  "telemetry-ram",
  "telemetry-gpu",
  "clock",
  "active-app",
  "volume-mute",
  "volume-step",
  "brightness-step",
  "auto-lock",
  "haptics-toggle",
  "nav-page",
  "open-url",
  "run-command",
  "webhook",
] as const satisfies readonly KeyKind[];

export function createOpenLoupeMcpServer(app: OpenLoupeApp): McpServer {
  const mcp = new McpServer({
    name: "open-loupedeck",
    version: "0.2.0",
  });

  // ---- Layout / Studio Control Tools (Add, Edit, Remove Keys & Pages!) ----
  mcp.tool(
    "deck_list_layout",
    "List all 5x3 pages and their 15 tactile key slots (0-14) on the Loupedeck.",
    {},
    async () => {
      const snap = app.getSnapshot();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                activePage: snap.activePage,
                pages: snap.pages,
                spotifyDevices: snap.spotifyDevices,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  mcp.tool(
    "deck_set_key",
    "Add or modify any tactile key slot (0-14, row-major on the 5x3 grid) on a Loupedeck page with a Lucide icon, label, color, and action.",
    {
      pageId: z
        .string()
        .describe(
          'Target page ID (e.g. "home", "spotify", "agents", "telemetry", or custom page)',
        ),
      slot: z
        .number()
        .int()
        .min(0)
        .max(14)
        .describe(
          "Key slot index 0..14 (row 0: 0-4, row 1: 5-9, row 2: 10-14)",
        ),
      kind: z.enum(KEY_KINDS).describe("Key widget/action type"),
      label: z
        .string()
        .optional()
        .describe("Short key label (fits cleanly inside 90x90 key)"),
      subtitle: z
        .string()
        .optional()
        .describe("Optional second line under label"),
      icon: z
        .string()
        .optional()
        .describe(
          'Any Lucide icon slug (e.g. "rocket", "terminal", "speaker", "github", "bot")',
        ),
      color: z
        .string()
        .optional()
        .describe('Hex accent color (e.g. "#1DB954", "#8B5CF6", "#38BDF8")'),
      params: z
        .record(z.any())
        .optional()
        .describe(
          'Action params (e.g. { page: "spotify" }, { url: "https://..." }, { command: "..." }, { index: 0 })',
        ),
    },
    async (args) => {
      const updated = app.setKeySlot(args.pageId, args.slot, {
        kind: args.kind,
        label: args.label,
        subtitle: args.subtitle,
        icon: args.icon,
        color: args.color,
        params: args.params,
      });
      if (!updated) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: false,
                error: "Page or slot not found",
              }),
            },
          ],
        };
      }
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              ok: true,
              pageId: args.pageId,
              slot: args.slot,
              key: updated.keys[args.slot],
            }),
          },
        ],
      };
    },
  );

  mcp.tool(
    "deck_remove_key",
    "Remove/clear a key slot (0-14) on a Loupedeck page, resetting it to empty.",
    {
      pageId: z.string(),
      slot: z.number().int().min(0).max(14),
    },
    async (args) => {
      const updated = app.setKeySlot(args.pageId, args.slot, { kind: "empty" });
      return {
        content: [
          { type: "text", text: JSON.stringify({ ok: Boolean(updated) }) },
        ],
      };
    },
  );

  mcp.tool(
    "deck_add_page",
    "Create or update a custom 5x3 Loupedeck page.",
    {
      id: z
        .string()
        .describe(
          'Unique page ID slug (e.g. "dev", "streaming", "home-assistant")',
        ),
      name: z.string().describe("Display name"),
      ledColor: z.string().optional().describe("Hex LED accent color"),
      dial2Mode: z
        .enum(["brightness", "spotify-volume"])
        .optional()
        .describe("Lower dial mode on this page"),
    },
    async (args) => {
      const page = app.upsertPage(args);
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: true, page }) }],
      };
    },
  );

  mcp.tool(
    "deck_remove_page",
    'Delete a custom 5x3 Loupedeck page (cannot delete "home").',
    {
      pageId: z.string(),
    },
    async (args) => {
      const ok = app.removePage(args.pageId);
      return { content: [{ type: "text", text: JSON.stringify({ ok }) }] };
    },
  );

  // ---- Spotify Connect Device Control ----
  mcp.tool(
    "deck_spotify_devices",
    "List available Spotify Connect speakers/devices (Sonos, PC, MacBook, iPhone) or transfer playback to one.",
    {
      transferToDeviceNameOrId: z
        .string()
        .optional()
        .describe(
          'Optional device ID or partial name (e.g. "Sonos") to immediately transfer Spotify playback to',
        ),
    },
    async (args) => {
      const devices = await app.spotify.refreshDevices();
      if (args.transferToDeviceNameOrId) {
        const q = args.transferToDeviceNameOrId.toLowerCase();
        const target = devices.find(
          (d) =>
            d.id === args.transferToDeviceNameOrId ||
            d.name.toLowerCase().includes(q),
        );
        if (!target) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  ok: false,
                  error: "Device not found",
                  devices,
                }),
              },
            ],
          };
        }
        const ok = await app.spotify.transferPlayback(target.id);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ ok, transferredTo: target, devices }),
            },
          ],
        };
      }
      return {
        content: [
          { type: "text", text: JSON.stringify({ ok: true, devices }) },
        ],
      };
    },
  );

  // ---- AI Agent Mission Control Tools ----
  mcp.tool(
    "deck_update_agent",
    "Push or update a live AI agent status key on the physical Loupedeck 5x3 grid.",
    {
      id: z
        .string()
        .describe('Unique agent identifier (e.g. "claude-1", "antigravity")'),
      name: z.string().optional().describe("Human-readable agent display name"),
      status: z.enum([
        "idle",
        "thinking",
        "coding",
        "running",
        "waiting",
        "done",
        "error",
      ]),
      task: z.string().describe("Short description of current task"),
      detail: z.string().optional(),
      progress: z.number().min(0).max(100).optional(),
      tokens: z.number().optional(),
      model: z.string().optional(),
    },
    async (args) => {
      const updated = app.agents.upsertAgent({ ...args, source: "mcp" });
      return {
        content: [
          { type: "text", text: JSON.stringify({ ok: true, agent: updated }) },
        ],
      };
    },
  );

  mcp.tool(
    "deck_request_approval",
    "Display a tactile Approve/Reject key grid on the physical Loupedeck with haptic buzz and wait for user tap.",
    {
      agentId: z.string(),
      agentName: z.string(),
      title: z.string(),
      description: z.string(),
      timeoutSec: z.number().min(5).max(300).optional(),
    },
    async (args) => {
      const { request, decision } = app.agents.requestApproval(args);
      const result = await decision;
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ approvalId: request.id, decision: result }),
          },
        ],
      };
    },
  );

  mcp.tool(
    "deck_render_card",
    "Display a temporary status/notification card across the center keys of the Loupedeck.",
    {
      title: z.string(),
      subtitle: z.string().optional(),
      body: z.string().optional(),
      accentColor: z.string().optional(),
      progress: z.number().min(0).max(100).optional(),
      durationSec: z.number().min(2).max(120).optional(),
    },
    async (args) => {
      const card = app.agents.setCustomCard(args);
      await app.vibrate("short");
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: true, card }) }],
      };
    },
  );

  mcp.tool(
    "deck_notify",
    "Trigger a haptic vibration and center-key HUD toast on the Loupedeck.",
    {
      title: z.string(),
      subtitle: z.string().optional(),
      haptic: z
        .enum(["short", "medium", "long", "buzz", "double", "low"])
        .optional(),
      accentColor: z.string().optional(),
    },
    async (args) => {
      await app.vibrate(args.haptic ?? "medium");
      app.showHud({
        kind: "toast",
        title: args.title,
        subtitle: args.subtitle,
        accentColor: args.accentColor ?? "#8B5CF6",
        durationMs: 2200,
      });
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: true }) }],
      };
    },
  );

  mcp.tool(
    "deck_set_page",
    "Switch the active Loupedeck page or customize a physical RGB button LED color.",
    {
      page: z.string().optional(),
      buttonId: z.string().optional(),
      buttonColor: z.string().optional(),
    },
    async (args) => {
      if (args.page) await app.setPage(args.page);
      if (args.buttonId && args.buttonColor) {
        await app.setButtonLed(args.buttonId, args.buttonColor);
      }
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: true }) }],
      };
    },
  );

  mcp.tool(
    "deck_get_state",
    "Read current Loupedeck state (hardware, active page, Spotify track, Spotify devices, telemetry, active agents).",
    {},
    async () => {
      const snap = app.getSnapshot();
      const compact = {
        ...snap,
        media: {
          ...snap.media,
          artworkDataUrl: snap.media.artworkDataUrl ? "[embedded]" : undefined,
        },
      };
      return {
        content: [{ type: "text", text: JSON.stringify(compact, null, 2) }],
      };
    },
  );

  return mcp;
}

export function mountMcpEndpoint(expressApp: Express, app: OpenLoupeApp): void {
  expressApp.post("/mcp", async (req: Request, res: Response) => {
    try {
      const server = createOpenLoupeMcpServer(app);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message ?? "MCP request failed" });
      }
    }
  });
}
