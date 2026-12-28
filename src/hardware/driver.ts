import { EventEmitter } from "node:events";
import { SerialPort } from "serialport";
import { discover, HAPTIC } from "loupedeck";
import type { DeviceInfo, HardwareEvent } from "../types.js";
import { DEFAULT_VIRTUAL_PROFILE } from "./profiles.js";

const WS_CLOSE_FRAME = Buffer.from([0x88, 0x80, 0x00, 0x00, 0x00, 0x00]);

async function resetStaleSerialSession(): Promise<void> {
  try {
    const ports = await SerialPort.list();
    const match = ports.find(
      (p) =>
        (p.vendorId && parseInt(p.vendorId, 16) === 0x2ec2) ||
        (p.vendorId && parseInt(p.vendorId, 16) === 0x1532),
    );
    if (!match) return;
    const sp = new SerialPort({ path: match.path, baudRate: 256000 });
    await Promise.race([
      new Promise<void>((res, rej) => {
        sp.once("open", () => res());
        sp.once("error", rej);
      }),
      new Promise<never>((_, rej) =>
        setTimeout(() => rej(new Error("open timeout")), 2000),
      ),
    ]);
    await new Promise<void>((res) => {
      sp.write(WS_CLOSE_FRAME, () => {
        sp.drain(() => res());
      });
    });
    await new Promise((r) => setTimeout(r, 180));
    await Promise.race([
      new Promise<void>((res) => sp.close(() => res())),
      new Promise<void>((r) => setTimeout(r, 1000)),
    ]);
    await new Promise((r) => setTimeout(r, 350));
  } catch {
    // Ignore if port cannot be pre-reset; discovery will handle errors
  }
}

export type HapticPattern =
  "short" | "medium" | "long" | "buzz" | "double" | "low";

const HAPTIC_MAP: Record<HapticPattern, number> = {
  short: HAPTIC.SHORT,
  medium: HAPTIC.MEDIUM,
  long: HAPTIC.LONG,
  buzz: HAPTIC.BUZZ,
  double: HAPTIC.RISE_FALL,
  low: HAPTIC.SHORT_LOW,
};

/** Fast RGBA (Uint8ClampedArray) -> RGB565 Little-Endian Buffer */
export function rgbaToRgb565LE(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Buffer {
  const pixelCount = width * height;
  const out = Buffer.allocUnsafe(pixelCount * 2);
  let src = 0;
  let dst = 0;
  for (let i = 0; i < pixelCount; i++) {
    const r = rgba[src++];
    const g = rgba[src++];
    const b = rgba[src++];
    src++; // skip alpha
    const rgb565 = ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >> 3);
    out[dst++] = rgb565 & 0xff;
    out[dst++] = (rgb565 >> 8) & 0xff;
  }
  return out;
}

export class LoupedeckDriver extends EventEmitter {
  private device: any = null;
  private isConnected = false;
  private discoveryTimer: NodeJS.Timeout | null = null;
  private isWritingFrame = false;
  private pendingFrame: {
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
  } | null = null;
  private ledColors: Record<string, string> = {
    "0": "#8B5CF6",
    "1": "#1DB954",
    "2": "#38BDF8",
    "3": "#F59E0B",
  };
  private hapticsEnabled = true;
  private brightness = 0.85;
  private info: DeviceInfo = {
    connected: false,
    mode: "virtual",
    model: DEFAULT_VIRTUAL_PROFILE.model,
    productId: DEFAULT_VIRTUAL_PROFILE.productId,
    width: DEFAULT_VIRTUAL_PROFILE.screenWidth,
    height: DEFAULT_VIRTUAL_PROFILE.screenHeight,
    cols: DEFAULT_VIRTUAL_PROFILE.cols,
    rows: DEFAULT_VIRTUAL_PROFILE.rows,
    dials: DEFAULT_VIRTUAL_PROFILE.dials,
    buttons: DEFAULT_VIRTUAL_PROFILE.buttons.map(String),
  };

  public getInfo(): DeviceInfo {
    return { ...this.info };
  }

  public getLedColors(): Record<string, string> {
    return { ...this.ledColors };
  }

  public setHapticsEnabled(enabled: boolean): void {
    this.hapticsEnabled = enabled;
  }

  public async start(): Promise<void> {
    await this.tryDiscover();
    if (!this.isConnected) {
      this.scheduleDiscovery();
    }
  }

  private scheduleDiscovery(): void {
    if (this.discoveryTimer) return;
    this.discoveryTimer = setInterval(() => {
      if (!this.isConnected && !this.device) {
        void this.tryDiscover();
      }
    }, 3000);
  }

  private async tryDiscover(): Promise<void> {
    if (this.device || this.isConnected) return;
    try {
      await resetStaleSerialSession();
      const dev: any = await discover({
        autoConnect: false,
        reconnectInterval: 0,
      });
      this.device = dev;

      dev.on("connect", async (connInfo: { address?: string }) => {
        this.isConnected = true;
        const centerDisplay = dev.displays?.center ?? {
          width: 480,
          height: 270,
        };
        this.info = {
          connected: true,
          mode: "hardware",
          model: dev.type || "Loupedeck",
          productId: dev.constructor?.productId
            ? dev.constructor.productId.toString(16).padStart(4, "0")
            : undefined,
          serialPath: connInfo?.address,
          width: centerDisplay.width,
          height: centerDisplay.height,
          cols: dev.columns ?? 5,
          rows: dev.rows ?? 3,
          dials: dev.knobs ?? ["knobTL", "knobCL"],
          buttons: (dev.buttons ?? [0, 1, 2, 3]).map(String),
        };
        console.log(
          `[hardware] Connected to ${this.info.model} (${this.info.width}x${this.info.height}) on ${connInfo?.address ?? "USB"}`,
        );

        try {
          await dev.setBrightness(this.brightness);
          for (const [id, color] of Object.entries(this.ledColors)) {
            await this.applyButtonColor(id, color);
          }
          if (this.hapticsEnabled) {
            await dev.vibrate(HAPTIC.SHORT);
          }
        } catch (err) {
          console.warn("[hardware] Post-connect init warning:", err);
        }

        this.emitEvent({ type: "connect", device: this.getInfo() });
      });

      dev.on("disconnect", (err?: Error) => {
        if (this.isConnected) {
          console.log("[hardware] Disconnected:", err?.message ?? "closed");
        }
        this.isConnected = false;
        this.device = null;
        this.info = {
          ...this.info,
          connected: false,
          mode: "virtual",
        };
        this.emitEvent({ type: "disconnect" });
        this.scheduleDiscovery();
      });

      dev.on("down", ({ id }: { id: string | number }) => {
        this.emitEvent({ type: "down", id: String(id) });
      });

      dev.on("up", ({ id }: { id: string | number }) => {
        this.emitEvent({ type: "up", id: String(id) });
      });

      dev.on("rotate", ({ id, delta }: { id: string; delta: number }) => {
        this.emitEvent({ type: "rotate", id: String(id), delta });
      });

      dev.on("touchstart", ({ changedTouches }: any) => {
        const t = changedTouches?.[0];
        if (!t) return;
        this.emitEvent({
          type: "touchstart",
          x: t.x,
          y: t.y,
          keyIndex: t.target?.key,
        });
      });

      dev.on("touchmove", ({ changedTouches }: any) => {
        const t = changedTouches?.[0];
        if (!t) return;
        this.emitEvent({ type: "touchmove", x: t.x, y: t.y });
      });

      dev.on("touchend", ({ changedTouches }: any) => {
        const t = changedTouches?.[0];
        if (!t) return;
        this.emitEvent({ type: "touchend", x: t.x, y: t.y });
      });

      await Promise.race([
        dev.connect(),
        new Promise<never>((_, rej) =>
          setTimeout(() => rej(new Error("Loupedeck connect timed out")), 4000),
        ),
      ]);
    } catch (err: any) {
      if (this.device) {
        try {
          await this.device.close();
        } catch {}
        this.device = null;
      }
      if (!this.discoveryTimer) {
        console.log(
          `[hardware] No physical Loupedeck ready yet (${err?.message ?? err}). Running in Virtual Deck mode & retrying every 3s...`,
        );
      }
      this.scheduleDiscovery();
    }
  }

  /** Allow Virtual Studio UI to inject touch/dial/button events seamlessly */
  public injectVirtualEvent(event: HardwareEvent): void {
    this.emitEvent(event);
  }

  private emitEvent(event: HardwareEvent): void {
    this.emit("event", event);
    this.emit(event.type, event);
  }

  public async setBrightness(value: number): Promise<void> {
    this.brightness = Math.max(0.05, Math.min(1, value));
    if (this.isConnected && this.device) {
      try {
        await this.device.setBrightness(this.brightness);
      } catch {
        // ignore transient write errors
      }
    }
  }

  public async setButtonColor(
    id: string | number,
    color: string,
  ): Promise<void> {
    const key = String(id);
    this.ledColors[key] = color;
    await this.applyButtonColor(key, color);
  }

  private async applyButtonColor(id: string, color: string): Promise<void> {
    if (!this.isConnected || !this.device) return;
    const hwButtons: (number | string)[] = this.device.buttons ?? [];
    const parsedId = /^\d+$/.test(id) ? Number(id) : id;
    if (!hwButtons.includes(parsedId)) return;
    try {
      await this.device.setButtonColor({ id: parsedId, color });
    } catch {
      // ignore invalid button IDs across models
    }
  }

  public async vibrate(pattern: HapticPattern = "short"): Promise<void> {
    if (!this.hapticsEnabled || !this.isConnected || !this.device) return;
    try {
      await this.device.vibrate(HAPTIC_MAP[pattern] ?? HAPTIC.SHORT);
    } catch {
      // ignore if device doesn't support haptics
    }
  }

  /**
   * Push an RGBA frame to the physical Loupedeck screen.
   * Coalesces back-to-back frames so serial link never stalls.
   */
  public pushFrameRGBA(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
  ): void {
    if (!this.isConnected || !this.device) return;
    if (this.isWritingFrame) {
      this.pendingFrame = { rgba, width, height };
      return;
    }
    void this.writeFrameNow(rgba, width, height);
  }

  private async writeFrameNow(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
  ): Promise<void> {
    if (!this.isConnected || !this.device) return;
    this.isWritingFrame = true;
    try {
      const targetW = this.info.width;
      const targetH = this.info.height;
      let rgb565: Buffer;
      if (width === targetW && height === targetH) {
        rgb565 = rgbaToRgb565LE(rgba, width, height);
      } else {
        // Crop/center-fit if a Live (360x270) is connected to a 480x270 canvas
        const cropped = new Uint8ClampedArray(targetW * targetH * 4);
        const offsetX = Math.max(0, Math.floor((width - targetW) / 2));
        for (let y = 0; y < Math.min(height, targetH); y++) {
          const srcStart = (y * width + offsetX) * 4;
          const dstStart = y * targetW * 4;
          cropped.set(
            rgba.subarray(srcStart, srcStart + targetW * 4),
            dstStart,
          );
        }
        rgb565 = rgbaToRgb565LE(cropped, targetW, targetH);
      }
      await this.device.drawBuffer(
        {
          id: "center",
          x: 0,
          y: 0,
          width: targetW,
          height: targetH,
          autoRefresh: true,
        },
        rgb565,
      );
    } catch (err) {
      // Serial write errors are handled by disconnect/reconnect
    } finally {
      this.isWritingFrame = false;
      if (this.pendingFrame) {
        const next = this.pendingFrame;
        this.pendingFrame = null;
        void this.writeFrameNow(next.rgba, next.width, next.height);
      }
    }
  }

  public async stop(): Promise<void> {
    if (this.discoveryTimer) {
      clearInterval(this.discoveryTimer);
      this.discoveryTimer = null;
    }
    if (this.device) {
      try {
        await this.device.close();
      } catch {
        // ignore
      }
      this.device = null;
    }
    this.isConnected = false;
  }
}
