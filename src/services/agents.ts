import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import si from "systeminformation";
import type {
  AgentInfo,
  AgentStatus,
  ApprovalRequest,
  CustomCard,
} from "../types.js";

interface PendingApprovalEntry {
  request: ApprovalRequest;
  resolve: (decision: "approved" | "rejected" | "timeout") => void;
  timer?: NodeJS.Timeout;
}

const KNOWN_LOCAL_AGENTS: Array<{
  id: string;
  name: string;
  provider: string;
  match: RegExp;
}> = [
  {
    id: "local-antigravity",
    name: "Antigravity",
    provider: "antigravity",
    match: /antigravity/i,
  },
  {
    id: "local-claude",
    name: "Claude Code",
    provider: "claude-code",
    match: /\bclaude\b/i,
  },
  {
    id: "local-codex",
    name: "Codex CLI",
    provider: "codex",
    match: /\bcodex\b/i,
  },
  {
    id: "local-cursor",
    name: "Cursor Agent",
    provider: "cursor",
    match: /\bcursor\b/i,
  },
  {
    id: "local-opencode",
    name: "OpenCode",
    provider: "opencode",
    match: /\bopencode\b/i,
  },
];

export class AgentManager extends EventEmitter {
  private agents = new Map<string, AgentInfo>();
  private pendingApprovals: PendingApprovalEntry[] = [];
  private customCard: CustomCard | null = null;
  private scanTimer: NodeJS.Timeout | null = null;

  public start(): void {
    void this.scanLocalProcesses();
    this.scanTimer = setInterval(() => {
      void this.scanLocalProcesses();
    }, 7000);
  }

  public stop(): void {
    if (this.scanTimer) {
      clearInterval(this.scanTimer);
      this.scanTimer = null;
    }
    for (const entry of this.pendingApprovals) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.resolve("timeout");
    }
    this.pendingApprovals = [];
  }

  private async scanLocalProcesses(): Promise<void> {
    try {
      const procs = await si.processes();
      const now = Date.now();
      const detectedIds = new Set<string>();

      for (const spec of KNOWN_LOCAL_AGENTS) {
        const hit = procs.list.find(
          (p) => spec.match.test(p.name) || spec.match.test(p.command || ""),
        );
        if (hit) {
          // Skip adding a duplicate process card if a live MCP/API agent with matching name already exists
          const hasLiveDuplicate = Array.from(this.agents.values()).some(
            (a) =>
              a.source !== "process" &&
              (a.name.toLowerCase() === spec.name.toLowerCase() ||
                a.provider === spec.provider),
          );
          if (hasLiveDuplicate) {
            this.agents.delete(spec.id);
            continue;
          }
          detectedIds.add(spec.id);
          const existing = this.agents.get(spec.id);
          if (
            existing &&
            existing.source !== "process" &&
            now - existing.updatedAt < 60_000
          ) {
            continue;
          }
          const activeStatus: AgentStatus =
            (hit.cpu ?? 0) > 2.5 ? "coding" : "idle";
          this.agents.set(spec.id, {
            id: spec.id,
            name: spec.name,
            provider: spec.provider,
            status: activeStatus,
            task:
              activeStatus === "coding"
                ? `Active (${Math.round(hit.cpu)}% CPU)`
                : "Running in background",
            detail: hit.name,
            updatedAt: now,
            source: "process",
          });
        }
      }

      // Remove stale process-only entries that exited
      for (const [id, agent] of this.agents.entries()) {
        if (agent.source === "process" && !detectedIds.has(id)) {
          this.agents.delete(id);
        }
      }
      this.emit("change");
    } catch {
      // ignore process scan errors
    }
  }

  public upsertAgent(input: {
    id: string;
    name?: string;
    provider?: string;
    status: AgentStatus;
    task: string;
    detail?: string;
    progress?: number;
    tokens?: number;
    model?: string;
    source?: "mcp" | "api";
  }): AgentInfo {
    const existing = this.agents.get(input.id);
    const agent: AgentInfo = {
      id: input.id,
      name: input.name || existing?.name || input.id,
      provider: input.provider || existing?.provider || "custom",
      status: input.status,
      task: input.task,
      detail: input.detail,
      progress:
        typeof input.progress === "number"
          ? Math.max(0, Math.min(100, Math.round(input.progress)))
          : undefined,
      tokens: input.tokens ?? existing?.tokens,
      model: input.model ?? existing?.model,
      updatedAt: Date.now(),
      source: input.source ?? "api",
    };

    const prevStatus = existing?.status;
    this.agents.set(agent.id, agent);

    // Evict any process-scanned duplicate with the same name/provider
    if (agent.source !== "process") {
      for (const [otherId, other] of this.agents.entries()) {
        if (
          otherId !== agent.id &&
          other.source === "process" &&
          (other.name.toLowerCase() === agent.name.toLowerCase() ||
            (agent.provider && other.provider === agent.provider))
        ) {
          this.agents.delete(otherId);
        }
      }
    }
    this.emit("change");

    if (agent.status === "waiting" && prevStatus !== "waiting") {
      this.emit("agent-alert", { agent, kind: "waiting" });
    } else if (agent.status === "done" && prevStatus !== "done") {
      this.emit("agent-alert", { agent, kind: "done" });
    } else if (agent.status === "error" && prevStatus !== "error") {
      this.emit("agent-alert", { agent, kind: "error" });
    }

    return agent;
  }

  public removeAgent(id: string): boolean {
    const ok = this.agents.delete(id);
    if (ok) this.emit("change");
    return ok;
  }

  public clearCompleted(): number {
    let removed = 0;
    for (const [id, agent] of this.agents.entries()) {
      if (
        agent.source !== "process" &&
        (agent.status === "done" || agent.status === "error")
      ) {
        this.agents.delete(id);
        removed++;
      }
    }
    if (removed > 0) this.emit("change");
    return removed;
  }

  public getAgents(): AgentInfo[] {
    const rank: Record<AgentStatus, number> = {
      waiting: 0,
      error: 1,
      coding: 2,
      thinking: 3,
      running: 4,
      done: 5,
      idle: 6,
    };
    return Array.from(this.agents.values()).sort((a, b) => {
      const r = rank[a.status] - rank[b.status];
      return r !== 0 ? r : b.updatedAt - a.updatedAt;
    });
  }

  public requestApproval(input: {
    agentId: string;
    agentName: string;
    title: string;
    description: string;
    timeoutSec?: number;
  }): {
    request: ApprovalRequest;
    decision: Promise<"approved" | "rejected" | "timeout">;
  } {
    const id = crypto.randomUUID().slice(0, 8);
    const timeoutMs = (input.timeoutSec ?? 120) * 1000;
    const request: ApprovalRequest = {
      id,
      agentId: input.agentId,
      agentName: input.agentName,
      title: input.title,
      description: input.description,
      createdAt: Date.now(),
      expiresAt: Date.now() + timeoutMs,
    };

    // Also mark agent as waiting
    this.upsertAgent({
      id: input.agentId,
      name: input.agentName,
      status: "waiting",
      task: input.title,
      detail: input.description,
      source: "mcp",
    });

    const decision = new Promise<"approved" | "rejected" | "timeout">(
      (resolve) => {
        const entry: PendingApprovalEntry = { request, resolve };
        entry.timer = setTimeout(() => {
          const idx = this.pendingApprovals.indexOf(entry);
          if (idx !== -1) {
            this.pendingApprovals.splice(idx, 1);
            this.emit("change");
            resolve("timeout");
          }
        }, timeoutMs);
        this.pendingApprovals.push(entry);
        this.emit("approval-requested", request);
        this.emit("change");
      },
    );

    return { request, decision };
  }

  public resolvePendingApproval(
    decision: "approved" | "rejected",
    approvalId?: string,
  ): ApprovalRequest | null {
    const idx = approvalId
      ? this.pendingApprovals.findIndex((p) => p.request.id === approvalId)
      : 0;
    if (idx < 0 || idx >= this.pendingApprovals.length) return null;

    const [entry] = this.pendingApprovals.splice(idx, 1);
    if (entry.timer) clearTimeout(entry.timer);

    const existing = this.agents.get(entry.request.agentId);
    if (existing) {
      this.upsertAgent({
        id: existing.id,
        name: existing.name,
        provider: existing.provider,
        status: decision === "approved" ? "running" : "idle",
        task:
          decision === "approved"
            ? `Approved: ${entry.request.title}`
            : `Rejected: ${entry.request.title}`,
        source: existing.source === "process" ? "api" : existing.source,
      });
    }

    entry.resolve(decision);
    this.emit("approval-resolved", { request: entry.request, decision });
    this.emit("change");
    return entry.request;
  }

  public getPendingApproval(): ApprovalRequest | null {
    return this.pendingApprovals[0]?.request ?? null;
  }

  public setCustomCard(
    card: Omit<CustomCard, "id"> & { durationSec?: number },
  ): CustomCard {
    const full: CustomCard = {
      id: crypto.randomUUID().slice(0, 8),
      title: card.title,
      subtitle: card.subtitle,
      body: card.body,
      accentColor: card.accentColor || "#8B5CF6",
      progress: card.progress,
      expiresAt: Date.now() + (card.durationSec ?? 12) * 1000,
    };
    this.customCard = full;
    this.emit("change");
    return full;
  }

  public clearCustomCard(): void {
    if (this.customCard) {
      this.customCard = null;
      this.emit("change");
    }
  }

  public getCustomCard(): CustomCard | null {
    if (
      this.customCard &&
      this.customCard.expiresAt &&
      Date.now() > this.customCard.expiresAt
    ) {
      this.customCard = null;
    }
    return this.customCard;
  }
}
