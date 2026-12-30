import jwt from "jsonwebtoken";
import Account from "../models/Account.js";
import User from "../models/User.js";
import { canAccessRoom } from "../middleware/auth.js";

const AUDIO_RANGE = 100;
const WORLD_WIDTH = 1000;
const WORLD_HEIGHT = 880;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function registerSocketHandlers(io) {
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
    } catch {
      return next(new Error("Invalid or expired token."));
    }
  });

  io.on("connection", (socket) => {
    console.log("User connected:", socket.id, `(${socket.data.userName})`);

    // Default every socket to main-office until it explicitly joins another room.
    socket.data.roomId = "main-office";
    void socket.join("main-office");

    const getCurrentRoomId = () => socket.data.roomId || "main-office";

    // Join a specific office room and isolate presence/audio to that room.
    socket.on("join-room", async ({ roomId } = {}, callback) => {
      const respond = typeof callback === "function" ? callback : () => {};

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

      const currentUser = users.find((user) => user.socketId === socket.id);
      const targetUser = users.find((user) => user.socketId === targetSocketId);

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

      return Math.hypot(dx, dy) <= AUDIO_RANGE;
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
      const respond = typeof callback === "function" ? callback : () => {};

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
      const respond = typeof callback === "function" ? callback : () => {};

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
            $maxDistance: AUDIO_RANGE,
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
      const x = Math.round(clamp(position.x, 0, WORLD_WIDTH));
      const y = Math.round(clamp(position.y, 0, WORLD_HEIGHT));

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

        socket.to(roomId).emit("avatar-moved", {
          id: socket.id,
          userId: socket.data.userId,
          name: socket.data.userName,
          x,
          y,
        });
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
}
