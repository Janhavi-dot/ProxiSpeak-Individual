import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import Account from "../models/Account.js";
import { authenticateToken } from "../middleware/auth.js";
import { createRateLimiter } from "../middleware/rateLimit.js";

const router = Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "Too many authentication attempts. Please try again later.",
});

// Register a new account
router.post("/signup", authRateLimiter, async (req, res) => {
  try {
    const { name, email, password, confirmPassword } = req.body ?? {};
    const trimmedName = typeof name === "string" ? name.trim() : "";
    const normalizedEmail =
      typeof email === "string" ? email.trim().toLowerCase() : "";

    if (!trimmedName || !normalizedEmail || typeof password !== "string" || !password) {
      return res.status(400).json({
        message: "All fields are required.",
      });
    }

    if (trimmedName.length > 80) {
      return res.status(400).json({
        message: "Name must be 80 characters or fewer.",
      });
    }

    if (!EMAIL_REGEX.test(normalizedEmail) || normalizedEmail.length > 254) {
      return res.status(400).json({
        message: "Please enter a valid email address.",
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

    const existingAccount = await Account.findOne({ email: normalizedEmail })
      .select("_id")
      .lean();

    if (existingAccount) {
      return res.status(409).json({
        message: "An account with this email already exists.",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const account = await Account.create({
      name: trimmedName,
      email: normalizedEmail,
      password: hashedPassword,
    });

    const token = jwt.sign({ id: account._id }, process.env.JWT_SECRET, {
      expiresIn: "1d",
    });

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
router.post("/login", authRateLimiter, async (req, res) => {
  try {
    const { email, password } = req.body ?? {};
    const normalizedEmail =
      typeof email === "string" ? email.trim().toLowerCase() : "";

    if (!normalizedEmail || typeof password !== "string" || !password) {
      return res.status(400).json({
        message: "Email and password are required.",
      });
    }

    const account = await Account.findOne({ email: normalizedEmail });

    if (!account) {
      return res.status(401).json({
        message: "Invalid email or password.",
      });
    }

    const passwordMatches = await bcrypt.compare(password, account.password);

    if (!passwordMatches) {
      return res.status(401).json({
        message: "Invalid email or password.",
      });
    }

    const token = jwt.sign({ id: account._id }, process.env.JWT_SECRET, {
      expiresIn: "1d",
    });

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

// Get currently logged-in user
router.get("/me", authenticateToken, async (req, res) => {
  try {
    const account = await Account.findById(req.userId)
      .select("_id name email")
      .lean();

    if (!account) {
      return res.status(401).json({
        message: "Account not found.",
      });
    }

    return res.json({
      user: {
        id: account._id,
        name: account.name,
        email: account.email,
      },
    });
  } catch (error) {
    console.error("Authentication verification error:", error.message);

    return res.status(500).json({
      message: "Unable to verify account.",
    });
  }
});

export default router;
