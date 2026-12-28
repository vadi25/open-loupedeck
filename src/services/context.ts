import type { ConfigStore } from "../config/store.js";
import type { ActiveWindowInfo, AutoSwitchRule, PageId } from "../types.js";

export interface ContextMatch {
  rule: AutoSwitchRule;
  page: PageId;
  ledColor?: string;
}

export class ContextSwitchService {
  private lastMatchedRuleId: string | null = null;
  private lastAppSignature = "";

  constructor(private readonly configStore: ConfigStore) {}

  public evaluate(activeWin: ActiveWindowInfo): ContextMatch | null {
    const cfg = this.configStore.get();
    if (!cfg.autoSwitchEnabled) return null;
    if (!activeWin.appName && !activeWin.title) return null;

    const sig = `${activeWin.appName}|${activeWin.title}`;
    if (sig === this.lastAppSignature) return null;
    this.lastAppSignature = sig;

    const haystack = `${activeWin.appName} ${activeWin.title}`.toLowerCase();
    for (const rule of cfg.autoSwitchRules) {
      if (!rule.enabled || !rule.pattern.trim()) continue;
      try {
        const rx = new RegExp(rule.pattern, "i");
        if (rx.test(haystack)) {
          if (rule.id === this.lastMatchedRuleId) return null;
          this.lastMatchedRuleId = rule.id;
          return {
            rule,
            page: rule.page,
            ledColor: rule.ledColor,
          };
        }
      } catch {
        if (haystack.includes(rule.pattern.toLowerCase())) {
          if (rule.id === this.lastMatchedRuleId) return null;
          this.lastMatchedRuleId = rule.id;
          return {
            rule,
            page: rule.page,
            ledColor: rule.ledColor,
          };
        }
      }
    }

    this.lastMatchedRuleId = null;
    return null;
  }

  public resetLastMatch(): void {
    this.lastMatchedRuleId = null;
    this.lastAppSignature = "";
  }
}
