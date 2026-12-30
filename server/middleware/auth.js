import jwt from "jsonwebtoken";
import Office from "../models/office.js";

export function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith("Bearer ")
    ? authHeader.split(" ")[1]
    : null;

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
    return next();
  });
}

export async function canAccessRoom(roomId, userId) {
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
}
