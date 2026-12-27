#!/usr/bin/env node
/**
 * Lightweight stdio MCP bridge that connects Claude Code, Antigravity, Codex,
 * or Cursor directly to the running OpenLoupe daemon on http://127.0.0.1:3030.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const BASE_URL = process.env.OPEN_LOUPEDECK_URL || 'http://127.0.0.1:3030';

async function callDaemon(path: string, method = 'GET', body?: unknown): Promise<any> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new Error(`OpenLoupe daemon error (${res.status}): ${await res.text()}`);
  }
  return res.json();
}

const server = new McpServer({
  name: 'open-loupedeck',
  version: '0.1.0',
});

server.tool(
  'deck_update_agent',
  'Push or update a live AI agent status card on the physical Loupedeck screen.',
  {
    id: z.string(),
    name: z.string().optional(),
    status: z.enum(['idle', 'thinking', 'coding', 'running', 'waiting', 'done', 'error']),
    task: z.string(),
    detail: z.string().optional(),
    progress: z.number().min(0).max(100).optional(),
    tokens: z.number().optional(),
    model: z.string().optional(),
  },
  async (args) => {
    const out = await callDaemon(`/api/agents/${encodeURIComponent(args.id)}`, 'POST', args);
    return { content: [{ type: 'text', text: JSON.stringify(out) }] };
  }
);

server.tool(
  'deck_request_approval',
  'Show an interactive Approve/Reject prompt on the physical Loupedeck glass with haptics and wait for user tap.',
  {
    agentId: z.string(),
    agentName: z.string(),
    title: z.string(),
    description: z.string(),
    timeoutSec: z.number().min(5).max(300).optional(),
  },
  async (args) => {
    const out = await callDaemon('/api/agents/approval', 'POST', args);
    return { content: [{ type: 'text', text: JSON.stringify(out) }] };
  }
);

server.tool(
  'deck_render_card',
  'Render a custom status/notification card onto the Loupedeck touchscreen.',
  {
    title: z.string(),
    subtitle: z.string().optional(),
    body: z.string().optional(),
    accentColor: z.string().optional(),
    progress: z.number().min(0).max(100).optional(),
    durationSec: z.number().min(2).max(120).optional(),
  },
  async (args) => {
    const out = await callDaemon('/api/card', 'POST', args);
    return { content: [{ type: 'text', text: JSON.stringify(out) }] };
  }
);

server.tool(
  'deck_notify',
  'Trigger a haptic pulse and HUD toast on the Loupedeck.',
  {
    title: z.string(),
    subtitle: z.string().optional(),
    haptic: z.enum(['short', 'medium', 'long', 'buzz', 'double', 'low']).optional(),
    accentColor: z.string().optional(),
  },
  async (args) => {
    const out = await callDaemon('/api/notify', 'POST', args);
    return { content: [{ type: 'text', text: JSON.stringify(out) }] };
  }
);

server.tool(
  'deck_set_page',
  'Switch the active Loupedeck page or button LED color.',
  {
    page: z.enum(['home', 'spotify', 'agents', 'telemetry']).optional(),
    buttonId: z.string().optional(),
    buttonColor: z.string().optional(),
  },
  async (args) => {
    if (args.page) await callDaemon('/api/page', 'POST', { page: args.page });
    if (args.buttonId && args.buttonColor) {
      await callDaemon('/api/led', 'POST', { id: args.buttonId, color: args.buttonColor });
    }
    return { content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] };
  }
);

server.tool(
  'deck_get_state',
  'Read the current Loupedeck state (hardware, Spotify track, active window, telemetry, agents).',
  {},
  async () => {
    const out = await callDaemon('/api/state');
    if (out.media?.artworkDataUrl) out.media.artworkDataUrl = '[embedded]';
    return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
