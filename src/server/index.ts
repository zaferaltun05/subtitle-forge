import path from "node:path";
import { fileURLToPath } from "node:url";
import { createSubtitleServer } from "./httpServer.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, "../web");
const assetsDir = path.resolve(__dirname, "../../assets");

const host = process.env.SUBTITLEFORGE_HOST || "127.0.0.1";
const port = Number(process.env.SUBTITLEFORGE_PORT || 47870);

const srv = createSubtitleServer(webDir, assetsDir);
srv
  .start(host, port)
  .then((bound) => {
    console.log(`SubtitleForge Studio running at http://${bound.host}:${bound.port}`);
  })
  .catch((err) => {
    console.error("SubtitleForge failed to start:", err);
    process.exit(1);
  });
