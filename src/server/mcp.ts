import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import type { OpenLoupeApp } from '../core/app.js';

export function createOpenLoupeMcpServer(app: OpenLoupeApp): McpServer {
  const mcp = new McpServer({
    name: 'open-loupedeck',
    version: '0.1.0',
  });

  mcp.tool(
    'deck_update_agent',
    'Push or update a live AI agent status card on the physical Loupedeck screen.',
    {
      id: z.string().describe('Unique agent identifier (e.g. "claude-1", "antigravity")'),
      name: z.string().optional().describe('Human-readable agent display name'),
      status: z
        .enum(['idle', 'thinking', 'coding', 'running', 'waiting', 'done', 'error'])
        .describe('Current live status of the agent'),
      task: z.string().describe('Short description of what the agent is currently doing'),
      detail: z.string().optional().describe('Optional extra detail or tool name'),
      progress: z.number().min(0).max(100).optional().describe('Optional completion percentage 0-100'),
      tokens: z.number().optional().describe('Optional token usage counter'),
      model: z.string().optional().describe('Optional model name'),
    },
    async (args) => {
      const updated = app.agents.upsertAgent({ ...args, source: 'mcp' });
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: true, agent: updated }) }],
      };
    }
  );

  mcp.tool(
    'deck_request_approval',
    'Display a pulsing Approve/Reject confirmation card on the physical Loupedeck glass with haptic buzz and wait for the user to tap Approve or Reject.',
    {
      agentId: z.string().describe('ID of the requesting agent'),
      agentName: z.string().describe('Display name of the agent'),
      title: z.string().describe('Short question or action title'),
      description: z.string().describe('Details about what the user is approving'),
      timeoutSec: z.number().min(5).max(300).optional().describe('Timeout in seconds (default 120)'),
    },
    async (args) => {
      const { request, decision } = app.agents.requestApproval(args);
      const result = await decision;
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ approvalId: request.id, decision: result }),
          },
        ],
      };
    }
  );

  mcp.tool(
    'deck_render_card',
    'Render a custom status/notification card directly onto the Loupedeck touchscreen.',
    {
      title: z.string().describe('Card headline'),
      subtitle: z.string().optional().describe('Small top category/subtitle'),
      body: z.string().optional().describe('Body text (up to 4 lines)'),
      accentColor: z.string().optional().describe('Hex color like #8B5CF6 or #1DB954'),
      progress: z.number().min(0).max(100).optional().describe('Optional progress bar 0-100'),
      durationSec: z.number().min(2).max(120).optional().describe('Auto-dismiss duration in seconds'),
    },
    async (args) => {
      const card = app.agents.setCustomCard(args);
      await app.vibrate('short');
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: true, card }) }],
      };
    }
  );

  mcp.tool(
    'deck_notify',
    'Trigger a haptic vibration and floating HUD toast on the Loupedeck.',
    {
      title: z.string().describe('Notification title'),
      subtitle: z.string().optional().describe('Optional subtitle'),
      haptic: z.enum(['short', 'medium', 'long', 'buzz', 'double', 'low']).optional(),
      accentColor: z.string().optional().describe('Hex accent color'),
    },
    async (args) => {
      await app.vibrate(args.haptic ?? 'medium');
      app.showHud({
        kind: 'toast',
        title: args.title,
        subtitle: args.subtitle,
        accentColor: args.accentColor ?? '#8B5CF6',
        durationMs: 2400,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: true }) }],
      };
    }
  );

  mcp.tool(
    'deck_set_page',
    'Switch the active Loupedeck page or customize a physical RGB button LED color.',
    {
      page: z.enum(['home', 'spotify', 'agents', 'telemetry']).optional(),
      buttonId: z.string().optional().describe('Physical button ID ("0", "1", "2", "3")'),
      buttonColor: z.string().optional().describe('Hex color for the physical button LED'),
    },
    async (args) => {
      if (args.page) await app.setPage(args.page);
      if (args.buttonId && args.buttonColor) {
        await app.setButtonLed(args.buttonId, args.buttonColor);
      }
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: true }) }],
      };
    }
  );

  mcp.tool(
    'deck_get_state',
    'Read the current Loupedeck state including connected hardware, Spotify now playing, active window, telemetry, and active agents.',
    {},
    async () => {
      const snap = app.getSnapshot();
      // Omit large artwork base64 from MCP text payload
      const compact = {
        ...snap,
        media: { ...snap.media, artworkDataUrl: snap.media.artworkDataUrl ? '[embedded]' : undefined },
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(compact, null, 2) }],
      };
    }
  );

  return mcp;
}

export function mountMcpEndpoint(expressApp: Express, app: OpenLoupeApp): void {
  expressApp.post('/mcp', async (req: Request, res: Response) => {
    try {
      const server = createOpenLoupeMcpServer(app);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message ?? 'MCP request failed' });
      }
    }
  });
}
