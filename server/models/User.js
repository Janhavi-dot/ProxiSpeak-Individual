
import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    socketId: {
      type: String,
      required: true,
      unique: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Account",
      index: true,
    },
    userName: {
      type: String,
      trim: true,
      default: "User",
    },
    roomId: {
      type: String,
      required: true,
      default: "main-office",
      index: true,
    },
    position: {
      type: [Number],
      required: true,
      validate: {
        validator: (coordinates) =>
          coordinates.length === 2 &&
          coordinates.every(Number.isFinite),
        message: "Position must contain [x, y].",
      },
    },
  },
  { timestamps: true }
);

userSchema.index({ position: "2d" });

const User = mongoose.model(
  "User",
  userSchema,
  "user_positions"
);

export default User;
