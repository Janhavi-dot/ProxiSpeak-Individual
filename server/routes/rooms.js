import { Router } from "express";
import Room from "../models/Room.js";
import { authenticateToken, canAccessRoom } from "../middleware/auth.js";

const router = Router();

// Load the office layout (including furniture and audio-blocking obstacles)
router.get("/", authenticateToken, async (req, res) => {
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
router.put("/", authenticateToken, async (req, res) => {
  try {
    const {
      roomId: bodyRoomId,
      width,
      height,
      furniture,
      obstacles = [],
    } = req.body ?? {};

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

    return res.json({
      message: "Office layout saved successfully.",
      room,
    });
  } catch (error) {
    console.error("Error saving office layout:", error);
    return res.status(500).json({
      message: "Failed to save office layout.",
    });
  }
});

export default router;
