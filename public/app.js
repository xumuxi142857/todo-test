/* ===== Auth State ===== */
let auth = { accessToken: null, user: null };

/* ===== View Management ===== */
function showView(name) {
  document.querySelectorAll(".auth-view, #view-app, #view-loading").forEach((el) => {
    el.style.display = "none";
  });
  if (name === "app") {
    document.getElementById("view-app").style.display = "";
  } else if (name === "loading") {
    document.getElementById("view-loading").style.display = "";
  } else {
    const el = document.getElementById("view-" + name);
    if (el) el.style.display = "";
  }
}

/* ===== API Helper ===== */
async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...options.headers };
  if (auth.accessToken) {
    headers["Authorization"] = "Bearer " + auth.accessToken;
  }

  let res = await fetch(path, { ...options, headers });

  // If 401 and not already refreshing, try to refresh
  if (res.status === 401 && !options._retry) {
    const refreshed = await refreshAuth();
    if (refreshed) {
      headers["Authorization"] = "Bearer " + auth.accessToken;
      res = await fetch(path, { ...options, headers });
    }
  }

  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "请求失败");
  return data;
}

/* ===== Auth Functions ===== */
async function refreshAuth() {
  try {
    const res = await fetch("/api/auth/refresh", {
      method: "POST",
      credentials: "same-origin",
    });
    if (!res.ok) return false;
    const data = await res.json();
    auth.accessToken = data.accessToken;
    auth.user = data.user;
    return true;
  } catch {
    return false;
  }
}

async function login(email, password) {
  const data = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ email, password }),
  }).then((r) => r.json());
  if (!data.accessToken) throw new Error(data.error);
  auth.accessToken = data.accessToken;
  auth.user = data.user;
}

async function register(email, password) {
  const data = await fetch("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ email, password }),
  }).then((r) => r.json());
  if (!data.accessToken) throw new Error(data.error);
  auth.accessToken = data.accessToken;
  auth.user = data.user;
}

async function logout() {
  try {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
  } catch { /* ignore */ }
  auth.accessToken = null;
  auth.user = null;
  showView("login");
}

/* ===== Time Format ===== */
function formatTime(iso) {
  if (!iso) return "";
  const now = Date.now();
  const diff = now - new Date(iso + "Z").getTime();
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return "刚刚";
  const min = Math.floor(sec / 60);
  if (min < 60) return min + " 分钟前";
  const hr = Math.floor(min / 60);
  if (hr < 24) return hr + " 小时前";
  const d = new Date(iso + "Z");
  return (
    d.getMonth() +
    1 +
    "/" +
    d.getDate() +
    " " +
    String(d.getHours()).padStart(2, "0") +
    ":" +
    String(d.getMinutes()).padStart(2, "0")
  );
}

/* ===== Todo App ===== */
let tasks = [];

function renderTasks() {
  const taskList = document.getElementById("taskList");
  const footer = document.getElementById("footer");

  taskList.innerHTML = "";
  if (tasks.length === 0) {
    taskList.innerHTML =
      '<div class="empty-state"><div class="empty-icon">&#x1F389;</div><div class="empty-text">暂无任务，享受你的空闲时间吧</div></div>';
    footer.style.display = "none";
    return;
  }

  footer.style.display = "flex";
  tasks.forEach((t, i) => {
    const li = document.createElement("li");
    li.className = "task-item" + (t.done ? " done" : "");
    li.innerHTML =
      '<div class="checkbox" data-action="toggle"></div>' +
      '<div class="task-body">' +
      '<div class="task-text" data-action="toggle">' +
      escapeHTML(t.text) +
      "</div>" +
      '<div class="task-time">' +
      formatTime(t.created_at) +
      "</div>" +
      "</div>" +
      '<button class="btn-delete" data-action="delete" title="删除">\u00D7</button>';

    li.addEventListener("click", (e) => {
      const action = e.target.dataset.action;
      if (action === "toggle") toggleTask(i);
      if (action === "delete") deleteTask(i);
    });
    taskList.appendChild(li);
  });
  updateCounter();
}

function updateCounter() {
  const remaining = tasks.filter((t) => !t.done).length;
  document.getElementById("counter").textContent =
    remaining === 0 ? "全部完成!" : remaining + " 项待完成";
}

function escapeHTML(str) {
  const el = document.createElement("span");
  el.textContent = str;
  return el.innerHTML;
}

async function loadTasks() {
  tasks = await api("/api/tasks");
  renderTasks();
}

async function addTask() {
  const input = document.getElementById("input");
  const text = input.value.trim();
  if (!text) return;
  await api("/api/tasks", { method: "POST", body: JSON.stringify({ text }) });
  input.value = "";
  await loadTasks();
}

async function toggleTask(i) {
  const t = tasks[i];
  await api("/api/tasks/" + t.id, {
    method: "PATCH",
    body: JSON.stringify({ done: !t.done }),
  });
  await loadTasks();
}

async function deleteTask(i) {
  const t = tasks[i];
  await api("/api/tasks/" + t.id, { method: "DELETE" });
  await loadTasks();
}

async function clearDone() {
  const doneTasks = tasks.filter((t) => t.done);
  for (const t of doneTasks) {
    await api("/api/tasks/" + t.id, { method: "DELETE" });
  }
  await loadTasks();
}

/* ===== Form Handlers ===== */
document.getElementById("form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("login-error");
  errEl.textContent = "";
  const inputs = e.target.querySelectorAll("input");
  try {
    await login(inputs[0].value, inputs[1].value);
    showView("app");
    document.getElementById("user-email").textContent = auth.user.email;
    await loadTasks();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById("form-register").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("register-error");
  errEl.textContent = "";
  const inputs = e.target.querySelectorAll("input");
  try {
    await register(inputs[0].value, inputs[1].value);
    showView("app");
    document.getElementById("user-email").textContent = auth.user.email;
    await loadTasks();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById("form-forgot").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msgEl = document.getElementById("forgot-message");
  const input = e.target.querySelector("input");
  const res = await fetch("/api/auth/forgot-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: input.value }),
  }).then((r) => r.json());
  msgEl.textContent = res.message;
});

document.getElementById("form-reset").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("reset-error");
  const msgEl = document.getElementById("reset-message");
  errEl.textContent = "";
  msgEl.textContent = "";
  const input = e.target.querySelector("input");
  const token = new URLSearchParams(location.search).get("token");
  try {
    const res = await fetch("/api/auth/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password: input.value }),
    }).then((r) => r.json());
    if (!res.ok) throw new Error(res.error);
    msgEl.textContent = res.message + "，即将跳转...";
    setTimeout(() => {
      history.replaceState(null, "", "/");
      showView("login");
    }, 1500);
  } catch (err) {
    errEl.textContent = err.message;
  }
});

/* ===== View Switching ===== */
document.addEventListener("click", (e) => {
  const viewLink = e.target.closest("[data-view]");
  if (viewLink) {
    e.preventDefault();
    const name = viewLink.dataset.view;
    history.replaceState(null, "", "/");
    showView(name);
  }
});

/* ===== App Events ===== */
document.getElementById("btnAdd").addEventListener("click", addTask);
document.getElementById("input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") addTask();
});
document.getElementById("btnClear").addEventListener("click", clearDone);
document.getElementById("btnLogout").addEventListener("click", logout);

/* ===== Init ===== */
(async function init() {
  showView("loading");

  // Check for password reset token in URL
  const params = new URLSearchParams(location.search);
  if (params.get("token")) {
    showView("reset");
    return;
  }

  // Try to restore session
  const ok = await refreshAuth();
  if (ok) {
    showView("app");
    document.getElementById("user-email").textContent = auth.user.email;
    await loadTasks();
  } else {
    showView("login");
  }
})();
