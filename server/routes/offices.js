import { Router } from "express";
import mongoose from "mongoose";
import Office from "../models/office.js";
import Room from "../models/Room.js";
import { authenticateToken } from "../middleware/auth.js";
import { createRateLimiter } from "../middleware/rateLimit.js";

const router = Router();

const joinRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: "Too many join attempts. Please try again later.",
});

// Create a new persistent office
router.post("/", authenticateToken, async (req, res) => {
  let roomId;

  try {
    const { name, description, visibility } = req.body ?? {};
    const trimmedName = typeof name === "string" ? name.trim() : "";
    const trimmedDescription =
      typeof description === "string" ? description.trim() : "";

    if (!trimmedName) {
      return res.status(400).json({
        message: "Office name is required.",
      });
    }

    if (trimmedName.length > 80) {
      return res.status(400).json({
        message: "Office name must be 80 characters or fewer.",
      });
    }

    if (trimmedDescription.length > 500) {
      return res.status(400).json({
        message: "Description must be 500 characters or fewer.",
      });
    }

    if (visibility && !["public", "private"].includes(visibility)) {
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
      name: trimmedName,
      description: trimmedDescription,
      owner: req.userId,
      members: [req.userId],
      visibility: visibility || "private",
      roomId,
    });

    const populatedOffice = await Office.findById(office._id)
      .populate("owner", "name email")
      .populate("members", "name email");

    return res.status(201).json({
      message: "Office created successfully.",
      office: populatedOffice,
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

// Get public offices the logged-in user has not yet joined (for discovery)
router.get("/public", authenticateToken, async (req, res) => {
  try {
    const offices = await Office.find({
      visibility: "public",
      owner: { $ne: req.userId },
      members: { $ne: req.userId },
    })
      .select("officeId name description visibility roomId owner members createdAt")
      .populate("owner", "name")
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    const formatted = offices.map((office) => ({
      _id: office._id,
      officeId: office.officeId,
      name: office.name,
      description: office.description,
      visibility: office.visibility,
      roomId: office.roomId,
      ownerName: office.owner?.name || "Owner",
      memberCount: Array.isArray(office.members) ? office.members.length : 1,
    }));

    return res.json({
      success: true,
      offices: formatted,
    });
  } catch (error) {
    console.error("Fetch public offices error:", error.message);

    return res.status(500).json({
      message: "Unable to fetch public offices.",
    });
  }
});

// Preview an office by its shareable Office ID before joining
router.get(
  "/invite/:officeId",
  authenticateToken,
  joinRateLimiter,
  async (req, res) => {
    try {
      const normalizedOfficeId = req.params.officeId.trim().toUpperCase();
      const office = await Office.findOne({ officeId: normalizedOfficeId })
        .select("officeId name description visibility roomId owner members")
        .populate("owner", "name")
        .lean();

      if (!office) {
        return res.status(404).json({
          message: "Office not found. Double-check the Office ID.",
        });
      }

      const alreadyMember =
        office.owner?._id?.toString() === req.userId ||
        office.members?.some((memberId) => memberId.toString() === req.userId);

      return res.json({
        success: true,
        office: {
          _id: office._id,
          officeId: office.officeId,
          name: office.name,
          description: office.description,
          visibility: office.visibility,
          roomId: office.roomId,
          ownerName: office.owner?.name || "Owner",
          memberCount: Array.isArray(office.members) ? office.members.length : 1,
          alreadyMember,
        },
      });
    } catch (error) {
      console.error("Invite preview error:", error.message);

      return res.status(500).json({
        message: "Unable to load office invite.",
      });
    }
  }
);

// Get members and metadata for a specific office
router.get("/room/:roomId/members", authenticateToken, async (req, res) => {
  try {
    const office = await Office.findOne({
      roomId: req.params.roomId,
    }).populate("members", "name email");

    if (!office) {
      return res.status(404).json({
        message: "Office not found.",
      });
    }

    const isMember =
      office.owner?.toString() === req.userId ||
      office.members.some((member) => member._id.toString() === req.userId);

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
});

// Get all offices created or joined by the logged-in user
router.get("/", authenticateToken, async (req, res) => {
  try {
    const offices = await Office.find({
      $or: [{ owner: req.userId }, { members: req.userId }],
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
router.post(
  "/:officeId/join",
  authenticateToken,
  joinRateLimiter,
  async (req, res) => {
    try {
      const normalizedOfficeId = req.params.officeId.trim().toUpperCase();
      const office = await Office.findOne({ officeId: normalizedOfficeId });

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

      const updatedOffice = await Office.findByIdAndUpdate(
        office._id,
        { $addToSet: { members: req.userId } },
        { new: true }
      )
        .populate("owner", "name email")
        .populate("members", "name email");

      // Notify anyone currently inside this room so their member list & count update live.
      const io = req.app.get("io");
      if (io && updatedOffice?.roomId) {
        io.to(updatedOffice.roomId).emit("office-members-updated", {
          roomId: updatedOffice.roomId,
          memberCount: updatedOffice.members?.length || 1,
        });
      }

      return res.json({
        message: "Joined office successfully.",
        office: updatedOffice,
      });
    } catch (error) {
      console.error("Join office error:", error.message);

      return res.status(500).json({
        message: "Unable to join office.",
      });
    }
  }
);

export default router;
