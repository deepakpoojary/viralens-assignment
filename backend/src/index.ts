import "dotenv/config";
import { createApp } from "./app";
import { jwtSecret } from "./auth";
import { initDb } from "./db";

const port = Number(process.env.PORT || 4000);
const host = process.env.HOST || "127.0.0.1";

try {
  jwtSecret(); // refuse to start with a missing or placeholder secret
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

initDb().then(() => {
  createApp().listen(port, host, () => console.log(`API listening on http://${host}:${port}`));
}).catch((error) => {
  console.error("Failed to initialize database:", error instanceof Error ? error.message : error);
  process.exit(1);
});
