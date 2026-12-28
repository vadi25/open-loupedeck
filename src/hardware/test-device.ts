import { createCanvas } from "@napi-rs/canvas";
import { SerialPort } from "serialport";
import { discover, HAPTIC } from "loupedeck";
import { rgbaToRgb565LE } from "./driver.js";

const WS_CLOSE_FRAME = Buffer.from([0x88, 0x80, 0x00, 0x00, 0x00, 0x00]);

/**
 * Send a WebSocket close frame to clear any stale session left behind if
 * Loupedeck2.exe or a previous process exited without closing cleanly.
 */
async function resetStaleLoupedeckSession(): Promise<string | null> {
  const ports = await SerialPort.list();
  const match = ports.find(
    (p) =>
      (p.vendorId && parseInt(p.vendorId, 16) === 0x2ec2) ||
      (p.vendorId && parseInt(p.vendorId, 16) === 0x1532),
  );
  if (!match) {
    console.log(
      "[test-hw] Serial ports found:",
      ports.map((p) => `${p.path} (${p.vendorId}:${p.productId})`),
    );
    return null;
  }
  console.log(
    `[test-hw] Found device on ${match.path} (VID:${match.vendorId} PID:${match.productId}). Sending WS close reset...`,
  );
  const sp = new SerialPort({ path: match.path, baudRate: 256000 });
  await new Promise<void>((res, rej) => {
    sp.once("open", () => res());
    sp.once("error", rej);
  });
  sp.write(WS_CLOSE_FRAME);
  await new Promise((r) => setTimeout(r, 150));
  await new Promise<void>((res) => sp.close(() => res()));
  await new Promise((r) => setTimeout(r, 150));
  return match.path;
}

async function main() {
  const portPath = await resetStaleLoupedeckSession();
  console.log("[test-hw] Discovering Loupedeck device...", portPath);
  const device: any = await discover({ autoConnect: false });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Connect timed out after 5s")),
      5000,
    );
    device.on("connect", (info: any) => {
      clearTimeout(timer);
      console.log(`[test-hw] Connected to ${device.type} on ${info?.address}`);
      resolve();
    });
    device.connect().catch((e: Error) => {
      clearTimeout(timer);
      reject(e);
    });
  });

  const info = await device.getInfo();
  console.log("[test-hw] Device info:", info);

  const w = device.displays.center.width;
  const h = device.displays.center.height;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext("2d");

  // Vibrant dark-mode neon splash graphic
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#0F172A");
  grad.addColorStop(0.5, "#1E1B4B");
  grad.addColorStop(1, "#064E3B");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "rgba(139, 92, 246, 0.35)";
  ctx.beginPath();
  ctx.arc(120, 80, 90, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(29, 185, 84, 0.30)";
  ctx.beginPath();
  ctx.arc(370, 195, 85, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = 'bold 34px "Segoe UI", sans-serif';
  ctx.textAlign = "center";
  ctx.fillText("OpenLoupe", w / 2, 118);

  ctx.fillStyle = "#34D399";
  ctx.font = '600 18px "Segoe UI", sans-serif';
  ctx.fillText(`${device.type} • Connected!`, w / 2, 152);

  ctx.fillStyle = "#94A3B8";
  ctx.font = '14px "Segoe UI", sans-serif';
  ctx.fillText(`FW ${info.version}  •  ${w}x${h} RGB565`, w / 2, 184);

  const imgData = ctx.getImageData(0, 0, w, h);
  const rgb565 = rgbaToRgb565LE(imgData.data, w, h);

  await device.setBrightness(0.9);
  await device.drawBuffer(
    { id: "center", x: 0, y: 0, width: w, height: h, autoRefresh: true },
    rgb565,
  );

  const colors = ["#8B5CF6", "#1DB954", "#38BDF8", "#F59E0B"];
  for (let i = 0; i < Math.min(device.buttons.length, colors.length); i++) {
    await device.setButtonColor({ id: device.buttons[i], color: colors[i] });
  }
  await device.vibrate(HAPTIC.MEDIUM);
  console.log(
    "[test-hw] Splash rendered & LEDs lit! Look at your Loupedeck Live S!",
  );

  await new Promise((r) => setTimeout(r, 800));
  await device.close();
  process.exit(0);
}

main().catch((err) => {
  console.error("[test-hw] Failed:", err);
  process.exit(1);
});
