const { Router } = require("express");
const db = require("../db");
const { authenticate } = require("../middleware/auth");

const router = Router();
router.use(authenticate);

// GET /api/tasks
router.get("/", (req, res) => {
  const tasks = db
    .prepare("SELECT id, text, done, created_at FROM tasks WHERE user_id = ? ORDER BY created_at DESC")
    .all(req.userId);
  res.json(tasks.map((t) => ({ ...t, done: !!t.done })));
});

// POST /api/tasks
router.post("/", (req, res) => {
  const { text } = req.body;
  if (!text || !text.trim()) {
    return res.status(400).json({ error: "任务内容不能为空" });
  }

  const result = db
    .prepare("INSERT INTO tasks (user_id, text) VALUES (?, ?)")
    .run(req.userId, text.trim());

  const task = db.prepare("SELECT id, text, done, created_at FROM tasks WHERE id = ?").get(
    result.lastInsertRowid
  );
  res.status(201).json({ ...task, done: !!task.done });
});

// PATCH /api/tasks/:id
router.patch("/:id", (req, res) => {
  const task = db
    .prepare("SELECT id, done FROM tasks WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.userId);

  if (!task) {
    return res.status(404).json({ error: "任务不存在" });
  }

  const done = req.body.done !== undefined ? (req.body.done ? 1 : 0) : (task.done ? 0 : 1);

  db.prepare("UPDATE tasks SET done = ? WHERE id = ?").run(done, task.id);

  const updated = db
    .prepare("SELECT id, text, done, created_at FROM tasks WHERE id = ?")
    .get(task.id);
  res.json({ ...updated, done: !!updated.done });
});

// DELETE /api/tasks/:id
router.delete("/:id", (req, res) => {
  const result = db
    .prepare("DELETE FROM tasks WHERE id = ? AND user_id = ?")
    .run(req.params.id, req.userId);

  if (result.changes === 0) {
    return res.status(404).json({ error: "任务不存在" });
  }
  res.json({ ok: true });
});

module.exports = router;
