import { OpenLoupeApp } from "./core/app.js";
import { createStudioServer } from "./server/api.js";

const PORT = Number(process.env.PORT || 3030);

async function main() {
  console.log("===============================================");
  console.log("  OpenLoupe — Open-Source Loupedeck Controller ");
  console.log("===============================================");

  const app = new OpenLoupeApp(PORT);
  const studio = createStudioServer(app);

  await studio.start();
  await app.start();

  const shutdown = async () => {
    console.log("\n[open-loupedeck] Shutting down cleanly...");
    await studio.stop();
    await app.stop();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((err) => {
  console.error("[open-loupedeck] Fatal startup error:", err);
  process.exit(1);
});
