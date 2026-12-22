import Account from "./models/Account.js";
import Office from "./models/office.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "./models/User.js";
import Room from "./models/Room.js";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { createClient } from "redis";
import { createAdapter } from "@socket.io/redis-adapter";

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  console.error("MONGODB_URI is missing from server/.env");
  process.exit(1);
}

const app = express();
const httpServer = createServer(app);

app.use(cors({ origin: "http://localhost:5173" }));
app.use(express.json());

// Register a new account
app.post("/api/auth/signup", async (req, res) => {
  try {
    const { name, email, password, confirmPassword } = req.body;

    if (!name?.trim() || !email?.trim() || !password) {
      return res.status(400).json({
        message: "All fields are required.",
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        message: "Password must contain at least 8 characters.",
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        message: "Passwords do not match.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existingAccount = await Account.findOne({
      email: normalizedEmail,
    });

    if (existingAccount) {
      return res.status(409).json({
        message: "An account with this email already exists.",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const account = await Account.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
    });

    const token = jwt.sign(
      { id: account._id },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    return res.status(201).json({
      message: "Account created successfully.",
      token,
      user: {
        id: account._id,
        name: account.name,
        email: account.email,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        message: "An account with this email already exists.",
      });
    }

    console.error("Signup error:", error.message);

    return res.status(500).json({
      message: "Unable to create account.",
    });
  }
});


// Login an existing account
app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email?.trim() || !password) {
      return res.status(400).json({
        message: "Email and password are required.",
      });
    }

    const account = await Account.findOne({
      email: email.trim().toLowerCase(),
    });

    if (!account) {
      return res.status(401).json({
        message: "Invalid email or password.",
      });
    }

    const passwordMatches = await bcrypt.compare(
      password,
      account.password
    );

    if (!passwordMatches) {
      return res.status(401).json({
        message: "Invalid email or password.",
      });
    }

    const token = jwt.sign(
      { id: account._id },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    return res.json({
      message: "Login successful.",
      token,
      user: {
        id: account._id,
        name: account.name,
        email: account.email,
      },
    });
  } catch (error) {
    console.error("Login error:", error.message);

    return res.status(500).json({
      message: "Unable to login.",
    });
  }
});

// Verify authentication token
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.split(" ")[1];

  if (!token) {
    return res.status(401).json({
      message: "Authentication required.",
    });
  }

  jwt.verify(token, process.env.JWT_SECRET, (error, decoded) => {
    if (error) {
      return res.status(403).json({
        message: "Invalid or expired token.",
      });
    }

    req.userId = decoded.id;
    next();
  });
};

// Check whether the user can access a given room layout.
const canAccessRoom = async (roomId, userId) => {
  if (roomId === "main-office") {
    return { allowed: true };
  }

  const office = await Office.findOne({ roomId }).select("members owner").lean();
  if (!office) {
    return { allowed: false, status: 404, message: "Office not found." };
  }

  const isMember =
    office.owner?.toString() === userId ||
    office.members?.some((memberId) => memberId.toString() === userId);

  if (!isMember) {
    return {
      allowed: false,
      status: 403,
      message: "You are not a member of this office.",
    };
  }

  return { allowed: true };
};

// Load the office layout (including furniture and audio-blocking obstacles)
app.get("/api/room", authenticateToken, async (req, res) => {
  try {
    const requestedRoomId =
      typeof req.query.roomId === "string" && req.query.roomId.trim()
        ? req.query.roomId.trim()
        : "main-office";

    const access = await canAccessRoom(requestedRoomId, req.userId);
    if (!access.allowed) {
      return res.status(access.status).json({ message: access.message });
    }

    const room = await Room.findOneAndUpdate(
      { roomId: requestedRoomId },
      {
        $setOnInsert: {
          roomId: requestedRoomId,
          width: 1000,
          height: 880,
          furniture: [],
          obstacles: [],
        },
      },
      {
        new: true,
        upsert: true,
        setDefaultsOnInsert: true,
      }
    ).lean();

    return res.json(room);
  } catch (error) {
    console.error("Error loading office layout:", error);
    return res.status(500).json({
      message: "Failed to load office layout.",
    });
  }
});

// Save or update the office layout
app.put("/api/room", authenticateToken, async (req, res) => {
  try {
    const {
      roomId: bodyRoomId,
      width,
      height,
      furniture,
      obstacles = [],
    } = req.body;

    const targetRoomId =
      typeof bodyRoomId === "string" && bodyRoomId.trim()
        ? bodyRoomId.trim()
        : typeof req.query.roomId === "string" && req.query.roomId.trim()
        ? req.query.roomId.trim()
        : "main-office";

    const access = await canAccessRoom(targetRoomId, req.userId);
    if (!access.allowed) {
      return res.status(access.status).json({ message: access.message });
    }

    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      !Array.isArray(furniture) ||
      !Array.isArray(obstacles)
    ) {
      return res.status(400).json({
        message:
          "Valid width, height, furniture, and obstacles data are required.",
      });
    }

    const room = await Room.findOneAndUpdate(
      { roomId: targetRoomId },
      {
        $set: {
          width,
          height,
          furniture,
          obstacles,
        },
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      }
    );

    res.json({
      message: "Office layout saved successfully.",
      room,
    });
  } catch (error) {
    console.error("Error saving office layout:", error);
    res.status(500).json({
      message: "Failed to save office layout.",
    });
  }
});

const io = new Server(httpServer, {
  cors: {
    origin: "http://localhost:5173",
    methods: ["GET", "POST"],
  },
});

// Create a new persistent office
app.post("/api/offices", authenticateToken, async (req, res) => {
  let roomId;

  try {
    const { name, description, visibility } = req.body;

    if (!name?.trim()) {
      return res.status(400).json({
        message: "Office name is required.",
      });
    }

    if (
      visibility &&
      !["public", "private"].includes(visibility)
    ) {
      return res.status(400).json({
        message: "Visibility must be public or private.",
      });
    }

    // Generate a unique room ID for this office.
    roomId = `office-${new mongoose.Types.ObjectId()}`;

    // Create the persistent room layout.
    await Room.create({
      roomId,
      width: 1000,
      height: 880,
      furniture: [],
      obstacles: [],
    });

    // Create the office and make its creator the owner and first member.
    const office = await Office.create({
      name: name.trim(),
      description: description?.trim() || "",
      owner: req.userId,
      members: [req.userId],
      visibility: visibility || "private",
      roomId,
    });

    return res.status(201).json({
      message: "Office created successfully.",
      office,
    });
  } catch (error) {
    // Remove the room if office creation fails.
    if (roomId) {
      await Room.deleteOne({ roomId }).catch((cleanupError) => {
        console.error("Room cleanup error:", cleanupError.message);
      });
    }

    console.error("Create office error:", error.message);

    return res.status(500).json({
      message: "Unable to create office.",
    });
  }
});


// Get currently logged-in user
// Get all offices created or joined by the logged-in user

// Get members of a specific office
app.get(
  "/api/offices/room/:roomId/members",
  authenticateToken,
  async (req, res) => {
    try {
      const office = await Office.findOne({
        roomId: req.params.roomId,
      }).populate("members", "name email");

      if (!office) {
        return res.status(404).json({
          message: "Office not found.",
        });
      }

      const isMember = office.members.some(
        (member) => member._id.toString() === req.userId
      );

      if (!isMember) {
        return res.status(403).json({
          message: "You are not a member of this office.",
        });
      }

      return res.json({
        success: true,
        office: {
          name: office.name,
          officeId: office.officeId,
          roomId: office.roomId,
          visibility: office.visibility,
        },
        members: office.members,
      });
    } catch (error) {
      console.error("Fetch office members error:", error.message);

      return res.status(500).json({
        message: "Unable to fetch office members.",
      });
    }
  }
);


app.get("/api/offices", authenticateToken, async (req, res) => {
  try {
    const offices = await Office.find({
      $or: [
        { owner: req.userId },
        { members: req.userId },
      ],
    })
      .populate("owner", "name email")
      .populate("members", "name email")
      .sort({ createdAt: -1 });

    return res.json({
      success: true,
      offices,
    });
  } catch (error) {
    console.error("Fetch offices error:", error.message);

    return res.status(500).json({
      message: "Unable to fetch offices.",
    });
  }
});

// Join an existing office using its Office ID
app.post(
  "/api/offices/:officeId/join",
  authenticateToken,
  async (req, res) => {
    try {
      const office = await Office.findOne({
        officeId: req.params.officeId.toUpperCase(),
      });

      if (!office) {
        return res.status(404).json({
          message: "Office not found.",
        });
      }

      const alreadyMember = office.members.some(
        (memberId) => memberId.toString() === req.userId
      );

      if (alreadyMember) {
        return res.status(400).json({
          message: "You are already a member of this office.",
        });
      }

      await Office.updateOne(
        { _id: office._id },
        { $addToSet: { members: req.userId } }
      );

      return res.json({
        message: "Joined office successfully.",
      });
    } catch (error) {
      console.error("Join office error:", error.message);

      res.status(500).json({
        message: "Unable to join office.",
      });
    }
  }
);

app.get("/api/auth/me", authenticateToken, async (req, res) => {
  try {
    const account = await Account.findById(req.userId)
      .select("_id name email")
      .lean();

    if (!account) {
      return res.status(401).json({
        message: "Account not found.",
      });
    }

    res.json({
      user: {
        id: account._id,
        name: account.name,
        email: account.email,
      },
    });
  } catch (error) {
    console.error("Authentication verification error:", error.message);

    res.status(500).json({
      message: "Unable to verify account.",
    });
  }
});

// Redis clients for sharing Socket.IO events across server instances.
const pubClient = createClient({
  url: process.env.REDIS_URL,
});

const subClient = pubClient.duplicate();

pubClient.on("error", (error) => {
  console.error("Redis publisher error:", error.message);
});

subClient.on("error", (error) => {
  console.error("Redis subscriber error:", error.message);
});

app.get("/", (req, res) => {
  res.json({ message: "ProxiSpeak backend is running" });
});

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    service: "ProxiSpeak API",
    database: mongoose.connection.readyState === 1
      ? "connected"
      : "disconnected",
  });
});

// Authenticate Socket.IO connections with JWT and attach account identity.
io.use(async (socket, next) => {
  try {
    const authHeader = socket.handshake.headers?.authorization;
    const headerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.split(" ")[1]
      : null;
    const token = socket.handshake.auth?.token || headerToken;

    if (!token || typeof token !== "string") {
      return next(new Error("Authentication required."));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const account = await Account.findById(decoded.id)
      .select("_id name")
      .lean();

    if (!account) {
      return next(new Error("Account not found."));
    }

    socket.data.userId = account._id.toString();
    socket.data.userName = account.name || "User";
    return next();
  } catch (error) {
    return next(new Error("Invalid or expired token."));
  }
});

io.on("connection", (socket) => {
  console.log("User connected:", socket.id, `(${socket.data.userName})`);

  // Default every socket to main-office until it explicitly joins another room.
  socket.data.roomId = "main-office";
  void socket.join("main-office");

  const getCurrentRoomId = () => socket.data.roomId || "main-office";
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  // Join a specific office room and isolate presence/audio to that room.
  socket.on("join-room", async ({ roomId } = {}, callback) => {
    const respond =
      typeof callback === "function" ? callback : () => {};

    const nextRoomId =
      typeof roomId === "string" && roomId.trim()
        ? roomId.trim()
        : "main-office";
    const previousRoomId = getCurrentRoomId();

    try {
      const access = await canAccessRoom(nextRoomId, socket.data.userId);
      if (!access.allowed) {
        respond({
          success: false,
          message: access.message || "You do not have access to this room.",
        });
        return;
      }

      if (previousRoomId !== nextRoomId) {
        await socket.leave(previousRoomId);
        socket.to(previousRoomId).emit("user-left", socket.id);
      }

      socket.data.roomId = nextRoomId;
      await socket.join(nextRoomId);

      await User.findOneAndUpdate(
        { socketId: socket.id },
        {
          $set: {
            roomId: nextRoomId,
            userId: socket.data.userId,
            userName: socket.data.userName,
          },
          $setOnInsert: {
            socketId: socket.id,
            position: [500, 590],
          },
        },
        { upsert: true, runValidators: true }
      );

      respond({ success: true, roomId: nextRoomId });
    } catch (error) {
      console.error("Failed to join room:", error.message);
      respond({ success: false, message: "Failed to join room." });
    }
  });

  // Check whether two users are in the same room and within 100 pixels.
  async function areUsersNearby(targetSocketId) {
    if (
      typeof targetSocketId !== "string" ||
      targetSocketId === socket.id
    ) {
      return false;
    }

    const roomId = getCurrentRoomId();

    const users = await User.find({
      roomId,
      socketId: { $in: [socket.id, targetSocketId] },
    })
      .select("socketId position")
      .lean();

    if (users.length !== 2) return false;

    const currentUser = users.find(
      (user) => user.socketId === socket.id
    );
    const targetUser = users.find(
      (user) => user.socketId === targetSocketId
    );

    if (
      !currentUser?.position ||
      !targetUser?.position ||
      currentUser.position.length < 2 ||
      targetUser.position.length < 2
    ) {
      return false;
    }

    const dx = currentUser.position[0] - targetUser.position[0];
    const dy = currentUser.position[1] - targetUser.position[1];

    return Math.hypot(dx, dy) <= 100;
  }

  // Relay WebRTC signaling only to nearby users.
  async function relayWebRTCSignal(event, targetSocketId, payload) {
    try {
      if (!(await areUsersNearby(targetSocketId))) {
        socket.emit("webrtc-error", {
          message: "Audio signaling requires a nearby user.",
        });
        return;
      }

      io.to(targetSocketId).emit(event, {
        from: socket.id,
        payload,
      });
    } catch (error) {
      console.error("WebRTC signaling failed:", error.message);

      socket.emit("webrtc-error", {
        message: "Unable to forward WebRTC signaling.",
      });
    }
  }

  socket.on("webrtc-offer", ({ targetSocketId, offer } = {}) => {
    if (!offer || typeof offer !== "object") return;

    void relayWebRTCSignal("webrtc-offer", targetSocketId, offer);
  });

  socket.on("webrtc-answer", ({ targetSocketId, answer } = {}) => {
    if (!answer || typeof answer !== "object") return;

    void relayWebRTCSignal("webrtc-answer", targetSocketId, answer);
  });

  socket.on(
    "webrtc-ice-candidate",
    ({ targetSocketId, candidate } = {}) => {
      if (!candidate || typeof candidate !== "object") return;

      void relayWebRTCSignal(
        "webrtc-ice-candidate",
        targetSocketId,
        candidate
      );
    }
  );

  // Send only currently connected users in the same room for avatar display.
  socket.on("get-connected-users", async (callback) => {
    const respond =
      typeof callback === "function" ? callback : () => {};

    try {
      const roomId = getCurrentRoomId();
      const connectedSockets = await io.in(roomId).fetchSockets();
      const connectedIds = connectedSockets
        .map((connectedSocket) => connectedSocket.id)
        .filter((id) => id !== socket.id);

      const users = await User.find({
        roomId,
        socketId: { $in: connectedIds },
      })
        .select("socketId userId userName position -_id")
        .lean();

      respond({
        success: true,
        users: users
          .filter(
            (user) =>
              user.position &&
              user.position.length === 2 &&
              user.position.every(Number.isFinite)
          )
          .map((user) => ({
            id: user.socketId,
            userId: user.userId ? user.userId.toString() : null,
            name: user.userName || "User",
            x: user.position[0],
            y: user.position[1],
          })),
      });
    } catch (error) {
      console.error("Failed to get connected users:", error.message);
      respond({ success: false, users: [] });
    }
  });

  // Send current nearby connected users in the same room using MongoDB $near.
  socket.on("get-nearby-users", async (callback) => {
    const respond =
      typeof callback === "function" ? callback : () => {};

    try {
      const roomId = getCurrentRoomId();
      const currentUser = await User.findOne({
        socketId: socket.id,
        roomId,
      })
        .select("position")
        .lean();

      if (!currentUser?.position) {
        respond({ success: true, users: [] });
        return;
      }

      const connectedSockets = await io.in(roomId).fetchSockets();
      const connectedIds = connectedSockets
        .map((connectedSocket) => connectedSocket.id)
        .filter((id) => id !== socket.id);

      if (connectedIds.length === 0) {
        respond({ success: true, users: [] });
        return;
      }

      const nearbyUsers = await User.find({
        roomId,
        socketId: { $in: connectedIds },
        position: {
          $near: currentUser.position,
          $maxDistance: 100,
        },
      })
        .select("socketId userName position -_id")
        .lean();

      respond({
        success: true,
        users: nearbyUsers.map((user) => ({
          id: user.socketId,
          name: user.userName || "User",
          x: user.position[0],
          y: user.position[1],
        })),
      });
    } catch (error) {
      console.error("Failed to find nearby users:", error.message);

      respond({
        success: false,
        users: [],
        message: "Failed to find nearby users.",
      });
    }
  });

  // Save avatar position and synchronize it with other clients in the same room.
  socket.on("avatar-move", async (position) => {
    if (
      !position ||
      !Number.isFinite(position.x) ||
      !Number.isFinite(position.y)
    ) {
      return;
    }

    const roomId = getCurrentRoomId();
    const x = Math.round(clamp(position.x, 0, 1000));
    const y = Math.round(clamp(position.y, 0, 880));

    try {
      await User.findOneAndUpdate(
        { socketId: socket.id },
        {
          $set: {
            roomId,
            userId: socket.data.userId,
            userName: socket.data.userName,
            position: [x, y],
          },
          $setOnInsert: {
            socketId: socket.id,
          },
        },
        {
          upsert: true,
          runValidators: true,
        }
      );

      const avatar = {
        id: socket.id,
        userId: socket.data.userId,
        name: socket.data.userName,
        x,
        y,
      };

      // Broadcast incrementally to other clients in the same room.
      socket.to(roomId).emit("avatar-moved", avatar);
    } catch (error) {
      console.error("Failed to update avatar position:", error.message);
    }
  });

  // Remove disconnected users and notify the remaining clients in the same room.
  socket.on("disconnect", async () => {
    console.log("User disconnected:", socket.id);
    const roomId = getCurrentRoomId();

    try {
      await User.deleteOne({ socketId: socket.id });
      socket.to(roomId).emit("user-left", socket.id);
    } catch (error) {
      console.error("Failed to remove disconnected user:", error.message);
    }
  });
});

// Connect to MongoDB before starting the HTTP server.
try {
  await mongoose.connect(MONGODB_URI);
  console.log("MongoDB connected successfully");

  // Connect both Redis clients before accepting connections.
  await Promise.all([
    pubClient.connect(),
    subClient.connect(),
  ]);
  console.log("Redis connected successfully");

  // Enable communication between multiple Socket.IO server instances.
  io.adapter(createAdapter(pubClient, subClient));
  console.log("Socket.IO Redis adapter enabled");

  const PORT = process.env.PORT || 5000;

  httpServer.listen(PORT, () => {
    console.log(`ProxiSpeak server running on port ${PORT}`);
  });
} catch (error) {
  console.error("Server startup failed:", error.message);
  process.exit(1);
}