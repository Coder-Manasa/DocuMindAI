
import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import path from "path";

import { connectDatabase } from "./config/database";
import authRoutes from "./routes/auth.routes";
import profileRoutes from "./routes/profile.routes";
import documentRoutes from "./routes/document.routes";
import chatRoutes from "./routes/chat.routes";

dotenv.config({
  path: path.resolve(__dirname, "../.env"),
});

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.disable("x-powered-by");

app.use(helmet());

app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN || "http://localhost:3000",
  })
);

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
let databaseReady: Promise<void> | undefined;
app.use((_req, _res, next) => {
  databaseReady ??= connectDatabase();
  void databaseReady.then(() => next(), (error) => {
    databaseReady = undefined;
    next(error);
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/auth/profile", profileRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/chat", chatRoutes);

const healthHandler = (_req: express.Request, res: express.Response) => {
  res.status(200).json({
    success: true,
    message: "DocuMind API is running",
    timestamp: new Date().toISOString(),
  });
};

app.get("/health", healthHandler);
app.get("/api/health", healthHandler);

const startServer = (): void => {
  app.listen(PORT, () => console.log(`DocuMind API running at http://localhost:${PORT}`));
};
if (process.env.VERCEL !== "1") startServer();
export default app;
