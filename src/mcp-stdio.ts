#!/usr/bin/env node
/**
 * Lightweight stdio MCP bridge that connects Claude Code, Antigravity, Codex,
 * or Cursor directly to the running OpenLoupe daemon on http://127.0.0.1:3030.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BASE_URL = process.env.OPEN_LOUPEDECK_URL || "http://127.0.0.1:3030";

async function callDaemon(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<any> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new Error(
      `OpenLoupe daemon error (${res.status}): ${await res.text()}`,
    );
  }
  return res.json();
}

const server = new McpServer({
  name: "open-loupedeck",
  version: "0.2.0",
});

server.tool(
  "deck_list_layout",
  "List all 5x3 Loupedeck pages and their 15 tactile key slots (0-14).",
  {},
  async () => {
    const out = await callDaemon("/api/layout");
    return { content: [{ type: "text", text: JSON.stringify(out, null, 2) }] };
  },
);

server.tool(
  "deck_set_key",
  "Add or modify any tactile key slot (0-14) on a Loupedeck 5x3 page.",
  {
    pageId: z.string(),
    slot: z.number().int().min(0).max(14),
    kind: z.string(),
    label: z.string().optional(),
    subtitle: z.string().optional(),
    icon: z.string().optional(),
    color: z.string().optional(),
    params: z.record(z.any()).optional(),
  },
  async (args) => {
    const { pageId, slot, ...key } = args;
    const out = await callDaemon(
      `/api/layout/pages/${encodeURIComponent(pageId)}/keys/${slot}`,
      "PUT",
      key,
    );
    return { content: [{ type: "text", text: JSON.stringify(out) }] };
  },
);

server.tool(
  "deck_remove_key",
  "Clear a key slot (0-14) on a Loupedeck page.",
  { pageId: z.string(), slot: z.number().int().min(0).max(14) },
  async (args) => {
    const out = await callDaemon(
      `/api/layout/pages/${encodeURIComponent(args.pageId)}/keys/${args.slot}`,
      "DELETE",
    );
    return { content: [{ type: "text", text: JSON.stringify(out) }] };
  },
);

server.tool(
  "deck_add_page",
  "Create or update a custom 5x3 Loupedeck page.",
  {
    id: z.string(),
    name: z.string(),
    ledColor: z.string().optional(),
    dial2Mode: z.enum(["brightness", "spotify-volume"]).optional(),
  },
  async (args) => {
    const out = await callDaemon("/api/layout/pages", "POST", args);
    return { content: [{ type: "text", text: JSON.stringify(out) }] };
  },
);

server.tool(
  "deck_remove_page",
  "Delete a custom 5x3 Loupedeck page.",
  { pageId: z.string() },
  async (args) => {
    const out = await callDaemon(
      `/api/layout/pages/${encodeURIComponent(args.pageId)}`,
      "DELETE",
    );
    return { content: [{ type: "text", text: JSON.stringify(out) }] };
  },
);

server.tool(
  "deck_spotify_devices",
  "List Spotify Connect speakers (Sonos, PC, MacBook) or transfer playback to one.",
  { transferToDeviceNameOrId: z.string().optional() },
  async (args) => {
    if (args.transferToDeviceNameOrId) {
      const out = await callDaemon("/api/spotify/transfer", "POST", {
        query: args.transferToDeviceNameOrId,
      });
      return { content: [{ type: "text", text: JSON.stringify(out) }] };
    }
    const out = await callDaemon("/api/spotify/devices");
    return { content: [{ type: "text", text: JSON.stringify(out) }] };
  },
);

server.tool(
  "deck_update_agent",
  "Push or update a live AI agent status key on the physical Loupedeck.",
  {
    id: z.string(),
    name: z.string().optional(),
    status: z.enum([
      "idle",
      "thinking",
      "coding",
      "running",
      "waiting",
      "done",
      "error",
    ]),
    task: z.string(),
    detail: z.string().optional(),
    progress: z.number().min(0).max(100).optional(),
    tokens: z.number().optional(),
    model: z.string().optional(),
  },
  async (args) => {
    const out = await callDaemon(
      `/api/agents/${encodeURIComponent(args.id)}`,
      "POST",
      args,
    );
    return { content: [{ type: "text", text: JSON.stringify(out) }] };
  },
);

server.tool(
  "deck_request_approval",
  "Show an interactive Approve/Reject prompt on the physical Loupedeck and wait for user tap.",
  {
    agentId: z.string(),
    agentName: z.string(),
    title: z.string(),
    description: z.string(),
    timeoutSec: z.number().min(5).max(300).optional(),
  },
  async (args) => {
    const out = await callDaemon("/api/agents/approval", "POST", args);
    return { content: [{ type: "text", text: JSON.stringify(out) }] };
  },
);

server.tool(
  "deck_render_card",
  "Display a custom status card on the Loupedeck.",
  {
    title: z.string(),
    subtitle: z.string().optional(),
    body: z.string().optional(),
    accentColor: z.string().optional(),
    progress: z.number().min(0).max(100).optional(),
    durationSec: z.number().min(2).max(120).optional(),
  },
  async (args) => {
    const out = await callDaemon("/api/card", "POST", args);
    return { content: [{ type: "text", text: JSON.stringify(out) }] };
  },
);

server.tool(
  "deck_notify",
  "Trigger a haptic pulse and HUD toast on the Loupedeck.",
  {
    title: z.string(),
    subtitle: z.string().optional(),
    haptic: z
      .enum(["short", "medium", "long", "buzz", "double", "low"])
      .optional(),
    accentColor: z.string().optional(),
  },
  async (args) => {
    const out = await callDaemon("/api/notify", "POST", args);
    return { content: [{ type: "text", text: JSON.stringify(out) }] };
  },
);

server.tool(
  "deck_set_page",
  "Switch the active Loupedeck page or button LED color.",
  {
    page: z.string().optional(),
    buttonId: z.string().optional(),
    buttonColor: z.string().optional(),
  },
  async (args) => {
    if (args.page) await callDaemon("/api/page", "POST", { page: args.page });
    if (args.buttonId && args.buttonColor) {
      await callDaemon("/api/led", "POST", {
        id: args.buttonId,
        color: args.buttonColor,
      });
    }
    return { content: [{ type: "text", text: JSON.stringify({ ok: true }) }] };
  },
);

server.tool(
  "deck_get_state",
  "Read the current Loupedeck state.",
  {},
  async () => {
    const out = await callDaemon("/api/state");
    if (out.media?.artworkDataUrl) out.media.artworkDataUrl = "[embedded]";
    return { content: [{ type: "text", text: JSON.stringify(out, null, 2) }] };
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
