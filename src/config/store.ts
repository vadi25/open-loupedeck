import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  DeckPageConfig,
  KeySlotConfig,
  OpenLoupeConfig,
  PageId,
} from "../types.js";
import { createDefaultPages, padKeys15 } from "./defaults.js";

const CONFIG_DIR = path.join(os.homedir(), ".open-loupedeck");
const CONFIG_PATH = path.join(CONFIG_DIR, "config.json");

export function createDefaultConfig(): OpenLoupeConfig {
  return {
    brightness: 0.85,
    hapticsEnabled: true,
    autoSwitchEnabled: true,
    defaultPage: "home",
    spotifyClientId: "",
    autoSwitchRules: [
      {
        id: "spotify",
        pattern: "spotify|music",
        page: "spotify",
        ledColor: "#1DB954",
        enabled: true,
      },
      {
        id: "code-agents",
        pattern:
          "code|cursor|antigravity|windowsterminal|wt|iterm|terminal|warp|alacritty|powershell|cmd",
        page: "agents",
        ledColor: "#8B5CF6",
        enabled: true,
      },
      {
        id: "system-monitor",
        pattern: "taskmgr|perfmon|activity monitor|hwinfo|msi afterburner",
        page: "telemetry",
        ledColor: "#06B6D4",
        enabled: true,
      },
    ],
    pages: createDefaultPages(),
  };
}

export class ConfigStore {
  private config: OpenLoupeConfig;

  constructor() {
    this.config = this.load();
  }

  private load(): OpenLoupeConfig {
    const defaults = createDefaultConfig();
    try {
      if (fs.existsSync(CONFIG_PATH)) {
        const raw = fs.readFileSync(CONFIG_PATH, "utf8");
        const parsed = JSON.parse(raw) as Partial<OpenLoupeConfig>;
        const pages =
          Array.isArray(parsed.pages) && parsed.pages.length > 0
            ? parsed.pages.map((p) => ({ ...p, keys: padKeys15(p.keys || []) }))
            : defaults.pages;
        return {
          ...defaults,
          ...parsed,
          autoSwitchRules: parsed.autoSwitchRules ?? defaults.autoSwitchRules,
          pages,
        };
      }
    } catch (err) {
      console.warn("[config] Failed to load config, using defaults:", err);
    }
    return defaults;
  }

  public save(): void {
    try {
      if (!fs.existsSync(CONFIG_DIR)) {
        fs.mkdirSync(CONFIG_DIR, { recursive: true });
      }
      fs.writeFileSync(
        CONFIG_PATH,
        JSON.stringify(this.config, null, 2),
        "utf8",
      );
    } catch (err) {
      console.warn("[config] Failed to save config:", err);
    }
  }

  public get(): OpenLoupeConfig {
    return this.config;
  }

  public update(patch: Partial<OpenLoupeConfig>): OpenLoupeConfig {
    this.config = { ...this.config, ...patch };
    if (patch.pages) {
      this.config.pages = patch.pages.map((p) => ({
        ...p,
        keys: padKeys15(p.keys || []),
      }));
    }
    this.save();
    return this.config;
  }

  public getPage(pageId: PageId): DeckPageConfig | undefined {
    return this.config.pages.find((p) => p.id === pageId);
  }

  public setKey(
    pageId: PageId,
    slot: number,
    keyConfig: KeySlotConfig,
  ): DeckPageConfig | null {
    if (slot < 0 || slot > 14) return null;
    const page = this.getPage(pageId);
    if (!page) return null;
    page.keys = padKeys15(page.keys);
    page.keys[slot] = { ...keyConfig };
    this.save();
    return page;
  }

  public swapKeys(
    pageId: PageId,
    fromSlot: number,
    toSlot: number,
  ): DeckPageConfig | null {
    if (fromSlot < 0 || fromSlot > 14 || toSlot < 0 || toSlot > 14) return null;
    const page = this.getPage(pageId);
    if (!page) return null;
    page.keys = padKeys15(page.keys);
    const tmp = page.keys[fromSlot];
    page.keys[fromSlot] = page.keys[toSlot];
    page.keys[toSlot] = tmp;
    this.save();
    return page;
  }

  public upsertPage(input: {
    id: string;
    name: string;
    ledColor?: string;
    dial2Mode?: "brightness" | "spotify-volume";
    keys?: KeySlotConfig[];
  }): DeckPageConfig {
    const existing = this.getPage(input.id);
    if (existing) {
      existing.name = input.name || existing.name;
      if (input.ledColor) existing.ledColor = input.ledColor;
      if (input.dial2Mode) existing.dial2Mode = input.dial2Mode;
      if (input.keys) existing.keys = padKeys15(input.keys);
      this.save();
      return existing;
    }
    const created: DeckPageConfig = {
      id: input.id,
      name: input.name,
      ledColor: input.ledColor || "#8B5CF6",
      dial2Mode: input.dial2Mode || "brightness",
      keys: padKeys15(
        input.keys || [
          {
            kind: "nav-page",
            label: "Home",
            icon: "home",
            params: { page: "home" },
          },
        ],
      ),
    };
    this.config.pages.push(created);
    this.save();
    return created;
  }

  public removePage(pageId: PageId): boolean {
    if (pageId === "home") return false;
    const before = this.config.pages.length;
    this.config.pages = this.config.pages.filter((p) => p.id !== pageId);
    if (this.config.pages.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  public resetPages(): DeckPageConfig[] {
    this.config.pages = createDefaultPages();
    this.save();
    return this.config.pages;
  }
}
