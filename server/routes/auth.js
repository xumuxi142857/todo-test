const { Router } = require("express");
const bcrypt = require("bcryptjs");
const db = require("../db");
const {
  signAccessToken,
  generateRefreshToken,
  hashToken,
  refreshTokenExpiry,
  resetTokenExpiry,
} = require("../utils/token");

const router = Router();

// POST /api/auth/register
router.post("/register", (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: "邮箱和密码不能为空" });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "密码至少6个字符" });
  }

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (existing) {
    return res.status(409).json({ error: "该邮箱已被注册" });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const result = db
    .prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)")
    .run(email, passwordHash);

  const userId = result.lastInsertRowid;
  const accessToken = signAccessToken(userId);
  const refreshToken = generateRefreshToken();
  const tokenHash = hashToken(refreshToken);

  db.prepare(
    "INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)"
  ).run(userId, tokenHash, refreshTokenExpiry());

  res.cookie("refresh_token", refreshToken, {
    httpOnly: true,
    sameSite: "strict",
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    path: "/api/auth",
  });

  res.status(201).json({ accessToken, user: { id: userId, email } });
});

// POST /api/auth/login
router.post("/login", (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: "邮箱和密码不能为空" });
  }

  const user = db
    .prepare("SELECT id, email, password_hash FROM users WHERE email = ?")
    .get(email);

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: "邮箱或密码错误" });
  }

  const accessToken = signAccessToken(user.id);
  const refreshToken = generateRefreshToken();
  const tokenHash = hashToken(refreshToken);

  db.prepare(
    "INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)"
  ).run(user.id, tokenHash, refreshTokenExpiry());

  res.cookie("refresh_token", refreshToken, {
    httpOnly: true,
    sameSite: "strict",
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: "/api/auth",
  });

  res.json({ accessToken, user: { id: user.id, email: user.email } });
});

// POST /api/auth/refresh
router.post("/refresh", (req, res) => {
  const token = req.cookies?.refresh_token;
  if (!token) {
    return res.status(401).json({ error: "未登录" });
  }

  const tokenHash = hashToken(token);
  const record = db
    .prepare(
      `SELECT rt.id, rt.user_id, rt.expires_at, u.email
       FROM refresh_tokens rt
       JOIN users u ON u.id = rt.user_id
       WHERE rt.token_hash = ?`
    )
    .get(tokenHash);

  if (!record || new Date(record.expires_at) < new Date()) {
    if (record) {
      db.prepare("DELETE FROM refresh_tokens WHERE id = ?").run(record.id);
    }
    res.clearCookie("refresh_token", { path: "/api/auth" });
    return res.status(401).json({ error: "登录已过期" });
  }

  // Rotate refresh token
  db.prepare("DELETE FROM refresh_tokens WHERE id = ?").run(record.id);

  const accessToken = signAccessToken(record.user_id);
  const newRefreshToken = generateRefreshToken();
  const newTokenHash = hashToken(newRefreshToken);

  db.prepare(
    "INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)"
  ).run(record.user_id, newTokenHash, refreshTokenExpiry());

  res.cookie("refresh_token", newRefreshToken, {
    httpOnly: true,
    sameSite: "strict",
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: "/api/auth",
  });

  res.json({
    accessToken,
    user: { id: record.user_id, email: record.email },
  });
});

// POST /api/auth/logout
router.post("/logout", (req, res) => {
  const token = req.cookies?.refresh_token;
  if (token) {
    const tokenHash = hashToken(token);
    db.prepare("DELETE FROM refresh_tokens WHERE token_hash = ?").run(tokenHash);
  }
  res.clearCookie("refresh_token", { path: "/api/auth" });
  res.json({ ok: true });
});

// POST /api/auth/forgot-password
router.post("/forgot-password", (req, res) => {
  const { email } = req.body;
  if (!email) {
    return res.status(400).json({ error: "请输入邮箱" });
  }

  // Always respond the same way to prevent email enumeration
  const user = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (user) {
    const resetToken = generateRefreshToken(); // reuse UUID generator
    const tokenHash = hashToken(resetToken);

    db.prepare(
      "INSERT INTO reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)"
    ).run(user.id, tokenHash, resetTokenExpiry());

    console.log("\n========================================");
    console.log("  密码重置链接（开发模式）");
    console.log(`  http://localhost:3000/reset?token=${resetToken}`);
    console.log("========================================\n");
  }

  res.json({
    ok: true,
    message: "如果该邮箱已注册，重置链接已发送",
  });
});

// POST /api/auth/reset-password
router.post("/reset-password", (req, res) => {
  const { token, password } = req.body;

  if (!token || !password) {
    return res.status(400).json({ error: "参数不完整" });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "密码至少6个字符" });
  }

  const tokenHash = hashToken(token);
  const record = db
    .prepare("SELECT id, user_id, expires_at FROM reset_tokens WHERE token_hash = ? AND used = 0")
    .get(tokenHash);

  if (!record || new Date(record.expires_at) < new Date()) {
    return res.status(400).json({ error: "重置链接无效或已过期" });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(
    passwordHash,
    record.user_id
  );
  db.prepare("UPDATE reset_tokens SET used = 1 WHERE id = ?").run(record.id);

  // Invalidate all refresh tokens for this user
  db.prepare("DELETE FROM refresh_tokens WHERE user_id = ?").run(record.user_id);

  res.json({ ok: true, message: "密码已重置，请重新登录" });
});

module.exports = router;
