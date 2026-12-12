import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import authRoutes from "./routes/auth.routes";
import documentsRoutes from "./routes/documents.routes";
import chatRoutes from "./routes/chat.routes";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  // The web app reaches the API through the Next.js rewrite on loopback; trust its X-Forwarded-For for rate limiting.
  app.set("trust proxy", "loopback");
  app.use(express.json({ limit: "100kb" }));

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.use("/api/auth", authRoutes);
  app.use("/api/documents", documentsRoutes);
  app.use("/api/chat", chatRoutes);

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      const tooLarge = err.code === "LIMIT_FILE_SIZE";
      return res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? "PDFs must be 25 MB or smaller." : "Invalid upload." });
    }
    if (err instanceof SyntaxError) return res.status(400).json({ error: "Malformed JSON body." });
    console.error("Request failed:", err instanceof Error ? err.message : "Unknown error");
    return res.status(500).json({ error: "Unexpected server error." });
  });

  return app;
}
