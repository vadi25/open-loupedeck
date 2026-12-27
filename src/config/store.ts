import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { OpenLoupeConfig } from '../types.js';

const CONFIG_DIR = path.join(os.homedir(), '.open-loupedeck');
const CONFIG_PATH = path.join(CONFIG_DIR, 'config.json');

export const DEFAULT_CONFIG: OpenLoupeConfig = {
  brightness: 0.85,
  hapticsEnabled: true,
  autoSwitchEnabled: true,
  defaultPage: 'home',
  spotifyClientId: '',
  autoSwitchRules: [
    {
      id: 'spotify',
      pattern: 'spotify|music',
      page: 'spotify',
      ledColor: '#1DB954',
      enabled: true,
    },
    {
      id: 'code-agents',
      pattern: 'code|cursor|antigravity|windowsterminal|wt|iterm|terminal|warp|alacritty|powershell|cmd',
      page: 'agents',
      ledColor: '#8B5CF6',
      enabled: true,
    },
    {
      id: 'system-monitor',
      pattern: 'taskmgr|perfmon|activity monitor|hwinfo|msi afterburner',
      page: 'telemetry',
      ledColor: '#06B6D4',
      enabled: true,
    },
  ],
};

export class ConfigStore {
  private config: OpenLoupeConfig;

  constructor() {
    this.config = this.load();
  }

  private load(): OpenLoupeConfig {
    try {
      if (fs.existsSync(CONFIG_PATH)) {
        const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
        const parsed = JSON.parse(raw) as Partial<OpenLoupeConfig>;
        return {
          ...DEFAULT_CONFIG,
          ...parsed,
          autoSwitchRules: parsed.autoSwitchRules ?? DEFAULT_CONFIG.autoSwitchRules,
        };
      }
    } catch (err) {
      console.warn('[config] Failed to load config, using defaults:', err);
    }
    return structuredClone(DEFAULT_CONFIG);
  }

  public save(): void {
    try {
      if (!fs.existsSync(CONFIG_DIR)) {
        fs.mkdirSync(CONFIG_DIR, { recursive: true });
      }
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(this.config, null, 2), 'utf8');
    } catch (err) {
      console.warn('[config] Failed to save config:', err);
    }
  }

  public get(): OpenLoupeConfig {
    return this.config;
  }

  public update(patch: Partial<OpenLoupeConfig>): OpenLoupeConfig {
    this.config = { ...this.config, ...patch };
    this.save();
    return this.config;
  }
}
