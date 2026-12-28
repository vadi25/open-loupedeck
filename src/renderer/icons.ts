import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadImage, type Image, type SKRSContext2D } from "@napi-rs/canvas";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICONS_DIR = path.resolve(
  __dirname,
  "../../node_modules/lucide-static/icons",
);

/**
 * Loads official Lucide SVG icons from `lucide-static`, colorizes stroke/fill,
 * rasterizes via @napi-rs/canvas `loadImage`, and caches permanently in memory.
 */
export class LucideIconCache {
  private svgCache = new Map<string, string | null>();
  private imgCache = new Map<string, Image>();
  private loading = new Set<string>();
  private onLoadedCallback?: () => void;

  public setOnLoaded(cb: () => void): void {
    this.onLoadedCallback = cb;
  }

  private readSvg(iconName: string): string | null {
    const clean = iconName.toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (this.svgCache.has(clean)) {
      return this.svgCache.get(clean) ?? null;
    }
    const filePath = path.join(ICONS_DIR, `${clean}.svg`);
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, "utf8");
        this.svgCache.set(clean, raw);
        return raw;
      }
    } catch {
      // ignore
    }
    this.svgCache.set(clean, null);
    return null;
  }

  public drawIcon(
    ctx: SKRSContext2D,
    iconName: string,
    cx: number,
    cy: number,
    size: number,
    color: string,
    filled = false,
  ): boolean {
    const key = `${iconName}|${color}|${filled ? "1" : "0"}`;
    const cached = this.imgCache.get(key);
    if (cached) {
      ctx.drawImage(cached, cx - size / 2, cy - size / 2, size, size);
      return true;
    }

    if (!this.loading.has(key)) {
      const rawSvg = this.readSvg(iconName) ?? this.readSvg("circle-dot");
      if (rawSvg) {
        this.loading.add(key);
        const colored = rawSvg
          .replace(/stroke="currentColor"/g, `stroke="${color}"`)
          .replace(/fill="none"/g, filled ? `fill="${color}"` : 'fill="none"')
          .replace(/stroke-width="2"/g, 'stroke-width="2.15"')
          .replace(/width="24"/g, 'width="64"')
          .replace(/height="24"/g, 'height="64"');
        loadImage(Buffer.from(colored, "utf8"))
          .then((img) => {
            this.imgCache.set(key, img);
            this.loading.delete(key);
            this.onLoadedCallback?.();
          })
          .catch(() => {
            this.loading.delete(key);
          });
      }
    }
    return false;
  }

  /** Preload common icons at startup so the very first frame is 100% sharp */
  public async preload(
    specs: Array<[string, string, boolean?]>,
  ): Promise<void> {
    await Promise.all(
      specs.map(async ([name, color, filled]) => {
        const key = `${name}|${color}|${filled ? "1" : "0"}`;
        if (this.imgCache.has(key)) return;
        const rawSvg = this.readSvg(name);
        if (!rawSvg) return;
        const colored = rawSvg
          .replace(/stroke="currentColor"/g, `stroke="${color}"`)
          .replace(/fill="none"/g, filled ? `fill="${color}"` : 'fill="none"')
          .replace(/stroke-width="2"/g, 'stroke-width="2.15"')
          .replace(/width="24"/g, 'width="64"')
          .replace(/height="24"/g, 'height="64"');
        try {
          const img = await loadImage(Buffer.from(colored, "utf8"));
          this.imgCache.set(key, img);
        } catch {
          // ignore
        }
      }),
    );
  }
}
