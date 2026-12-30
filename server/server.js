import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";
import { createClient } from "redis";
import { createAdapter } from "@socket.io/redis-adapter";

import authRoutes from "./routes/auth.js";
import officeRoutes from "./routes/offices.js";
import roomRoutes from "./routes/rooms.js";
import { registerSocketHandlers } from "./sockets/index.js";

// Always load server/.env regardless of the working directory used to start Node.
dotenv.config({ path: fileURLToPath(new URL("./.env", import.meta.url)) });

const REQUIRED_ENV_VARS = ["MONGODB_URI", "JWT_SECRET", "REDIS_URL"];
const missingEnvVars = REQUIRED_ENV_VARS.filter((name) => !process.env[name]);

if (missingEnvVars.length > 0) {
  console.error(
    `Missing required environment variable(s) in server/.env: ${missingEnvVars.join(", ")}`
  );
  process.exit(1);
}

const CLIENT_ORIGINS = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const allowedOrigins = new Set(CLIENT_ORIGINS);
// Also allow matching loopback IPv4 origins when localhost is configured.
for (const origin of CLIENT_ORIGINS) {
  if (origin.startsWith("http://localhost:")) {
    allowedOrigins.add(origin.replace("http://localhost:", "http://127.0.0.1:"));
  } else if (origin.startsWith("http://127.0.0.1:")) {
    allowedOrigins.add(origin.replace("http://127.0.0.1:", "http://localhost:"));
  }
}

const corsOptions = {
  origin(origin, callback) {
    // Allow same-origin / non-browser requests without an Origin header.
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/+$/, "");
    if (allowedOrigins.has(normalized)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
};

const app = express();
const httpServer = createServer(app);

app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});
app.use(cors(corsOptions));
app.use(express.json({ limit: "256kb" }));

app.use("/api/auth", authRoutes);
app.use("/api/offices", officeRoutes);
app.use("/api/room", roomRoutes);

app.get("/", (req, res) => {
  res.json({ message: "ProxiSpeak backend is running" });
});

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    service: "ProxiSpeak API",
    database:
      mongoose.connection.readyState === 1 ? "connected" : "disconnected",
    redis: pubClient.isReady && subClient.isReady ? "connected" : "disconnected",
  });
});

// Handle malformed JSON payloads cleanly
app.use((error, req, res, next) => {
  if (error?.type === "entity.parse.failed") {
    return res.status(400).json({ message: "Invalid JSON payload." });
  }
  return next(error);
});

const io = new Server(httpServer, {
  cors: corsOptions,
});

app.set("io", io);

registerSocketHandlers(io);

// Redis clients for sharing Socket.IO events across server instances.
const pubClient = createClient({ url: process.env.REDIS_URL });
const subClient = pubClient.duplicate();

pubClient.on("error", (error) => {
  console.error("Redis publisher error:", error.message);
});

subClient.on("error", (error) => {
  console.error("Redis subscriber error:", error.message);
});

async function shutdown(signal) {
  console.log(`${signal} received, shutting down gracefully...`);
  httpServer.close();
  await Promise.allSettled([
    io.close(),
    pubClient.isOpen ? pubClient.quit() : Promise.resolve(),
    subClient.isOpen ? subClient.quit() : Promise.resolve(),
    mongoose.connection.readyState !== 0
      ? mongoose.disconnect()
      : Promise.resolve(),
  ]);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

// Connect to MongoDB and Redis before accepting traffic.
try {
  await mongoose.connect(process.env.MONGODB_URI);
  console.log("MongoDB connected successfully");

  await Promise.all([pubClient.connect(), subClient.connect()]);
  console.log("Redis connected successfully");

  io.adapter(createAdapter(pubClient, subClient));
  console.log("Socket.IO Redis adapter enabled");

  const PORT = process.env.PORT || 5000;

  httpServer.listen(PORT, () => {
    console.log(`ProxiSpeak server running on port ${PORT}`);
    console.log(`Allowed CORS origins: ${[...allowedOrigins].join(", ")}`);
  });
} catch (error) {
  console.error("Server startup failed:", error.message);
  process.exit(1);
}
