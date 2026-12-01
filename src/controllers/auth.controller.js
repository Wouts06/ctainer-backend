import bcrypt from "bcrypt";
import crypto from "crypto";
import prisma from "../prisma.js";
import { signToken } from "../utils/jwt.js";
import { sendMail } from "../utils/mailer.js";

const RESET_TOKEN_MINUTES = 60;
const MIN_PASSWORD_LENGTH = 8;

// Simple in-memory throttle for reset requests: per email and per IP
const resetRequests = new Map();
function throttled(key, max, windowMs) {
  const now = Date.now();
  const rec = (resetRequests.get(key) || []).filter(t => now - t < windowMs);
  if (rec.length >= max) {
    resetRequests.set(key, rec);
    return true;
  }
  rec.push(now);
  resetRequests.set(key, rec);
  return false;
}

function clientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  return (fwd ? String(fwd).split(",")[0].trim() : req.ip) || null;
}

async function audit(req, { userId = null, email, event, detail = null }) {
  try {
    await prisma.loginAudit.create({
      data: {
        userId,
        email: String(email || "").slice(0, 200),
        event,
        detail,
        ip: clientIp(req),
        userAgent: String(req.headers["user-agent"] || "").slice(0, 300) || null
      }
    });
  } catch (err) {
    // Auditing must never block signing in
    console.error("[audit] failed to record:", err.message);
  }
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/* =========================
   LOGIN
========================= */
export async function login(req, res) {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: "Email and password required" });
  }

  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) {
    await audit(req, { email, event: "LOGIN_FAILED", detail: "Unknown email" });
    return res.status(401).json({ message: "Invalid credentials" });
  }

  if (!user.active) {
    await audit(req, { userId: user.id, email, event: "LOGIN_FAILED", detail: "Account disabled" });
    return res.status(401).json({ message: "Invalid credentials" });
  }

  const valid = await bcrypt.compare(password, user.password);
  if (!valid) {
    await audit(req, { userId: user.id, email, event: "LOGIN_FAILED", detail: "Wrong password" });
    return res.status(401).json({ message: "Invalid credentials" });
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() }
  });
  await audit(req, { userId: user.id, email, event: "LOGIN_SUCCESS" });

  const token = signToken(user);

  res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      role: user.role,
      email: user.email
    }
  });
}

/* =========================
   FORGOT PASSWORD
   Always answers the same way so it can't be used to discover which
   emails have accounts. The reset link is emailed, never returned.
========================= */
export async function forgotPassword(req, res) {
  const email = String(req.body.email || "").trim();
  const ok = { success: true };

  if (!email) return res.json(ok);

  const ip = clientIp(req);
  if (throttled(`ip:${ip}`, 10, 60 * 60 * 1000) || throttled(`email:${email.toLowerCase()}`, 3, 60 * 60 * 1000)) {
    return res.json(ok);
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.active) return res.json(ok);

  const token = crypto.randomBytes(32).toString("hex");

  await prisma.user.update({
    where: { id: user.id },
    data: {
      // only a hash is stored, so a database leak can't be used to reset accounts
      resetToken: hashToken(token),
      resetTokenExpiry: new Date(Date.now() + RESET_TOKEN_MINUTES * 60 * 1000)
    }
  });

  const base = (process.env.APP_URL || "").replace(/\/$/, "");
  const link = `${base}/reset-password?token=${token}`;

  const sent = await sendMail({
    to: user.email,
    subject: "Reset your ctainer password",
    text: `Hi ${user.name},\n\nUse this link to choose a new password (valid for ${RESET_TOKEN_MINUTES} minutes):\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
    html: `<p>Hi ${user.name},</p><p>Use the link below to choose a new password (valid for ${RESET_TOKEN_MINUTES} minutes):</p><p><a href="${link}">Reset my password</a></p><p>If you didn't ask for this, you can ignore this email.</p>`
  });

  await audit(req, {
    userId: user.id,
    email,
    event: "PASSWORD_RESET_REQUESTED",
    detail: sent ? null : "Email failed to send"
  });

  res.json(ok);
}

/* =========================
   RESET PASSWORD
========================= */
export async function resetPassword(req, res) {
  const { token, password } = req.body;

  if (!token || !password) {
    return res.status(400).json({ message: "Missing token or password" });
  }

  if (String(password).length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
  }

  const user = await prisma.user.findFirst({
    where: {
      resetToken: hashToken(String(token)),
      resetTokenExpiry: { gt: new Date() }
    }
  });

  if (!user) {
    return res.status(400).json({ message: "This reset link is invalid or has expired" });
  }

  const hash = await bcrypt.hash(password, 10);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      password: hash,
      resetToken: null,
      resetTokenExpiry: null
    }
  });

  await audit(req, { userId: user.id, email: user.email, event: "PASSWORD_RESET" });

  res.json({ success: true });
}
