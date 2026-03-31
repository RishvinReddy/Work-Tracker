// ═══════════════════════════════════════════════
//  WORK PROCESS TRACKER – In-Memory Engine
//  All logic runs in the browser. No backend needed.
// ═══════════════════════════════════════════════

// ─── STATE ───────────────────────────────────────
const state = {
  users: [
    { id: 1, role: "admin",  name: "Admin",    skills: [] },
    { id: 2, role: "member", name: "Alice",    skills: ["React", "Node"] },
    { id: 3, role: "member", name: "Bob",      skills: ["Design"] },
    { id: 4, role: "member", name: "Charlie",  skills: ["Python"] },
  ],
  tasks: [],
  dependencies: [],
  currentRole: "admin",
  nextId: 1,
};

// ─── CORE LOGIC ──────────────────────────────────

/** Check if a task is blocked by any of its unmet dependencies */
function isBlocked(taskId) {
  const deps = state.dependencies.filter(d => d.toTaskId === taskId);
  for (const dep of deps) {
    const parent = state.tasks.find(t => t.id === dep.fromTaskId);
    if (!parent) continue;
    if (dep.type === "full"    && parent.progress < 100)          return true;
    if (dep.type === "partial" && parent.progress < dep.threshold) return true;
  }
  return false;
}

/** Compute status dynamically — never set manually */
function computeStatus(taskId) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return "done";
  if (task.progress >= 100) return "done";
  if (isBlocked(taskId))    return "blocked";
  return "in-progress";
}

/** Sync one task's status and cascade to all its dependents */
function syncAndCascade(taskId) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return;
  task.status = computeStatus(taskId);

  // Forward + Reverse cascade: re-evaluate every child
  const children = state.dependencies.filter(d => d.fromTaskId === taskId);
  for (const dep of children) {
    syncAndCascade(dep.toTaskId); // recursive cascade
  }
}

/** DFS cycle detection – returns true if adding from→to would create a cycle */
function hasCycle(from, to, visited = new Set()) {
  if (from === to) return true;
  if (visited.has(from)) return false;
  visited.add(from);
  const nexts = state.dependencies.filter(d => d.fromTaskId === from);
  for (const dep of nexts) {
    if (hasCycle(dep.toTaskId, to, visited)) return true;
  }
  return false;
}

/** Admin insights: bottlenecks + member workload */
function getInsights() {
  // Bottlenecks: tasks that block ≥1 others and aren't done
  const bottlenecks = state.tasks
    .map(t => ({
      ...t,
      blocksCount: state.dependencies.filter(d => d.fromTaskId === t.id).length,
    }))
    .filter(t => t.blocksCount > 0 && t.progress < 100)
    .sort((a, b) => b.blocksCount - a.blocksCount);

  // Workload per member
  const workload = {};
  state.users.filter(u => u.role === "member").forEach(u => {
    const active = state.tasks.filter(t => t.assignedTo === u.id && t.status !== "done").length;
    workload[u.id] = { name: u.name, active, overloaded: active > 3 };
  });

  return { bottlenecks, workload };
}

// ─── TASK ACTIONS ─────────────────────────────────

function createTask({ title, description, priority, assignedTo }) {
  if (!title.trim()) return { ok: false, error: "Title is required" };
  const task = {
    id: state.nextId++,
    title: title.trim(),
    description: description || "",
    priority: priority || "medium",
    assignedTo: assignedTo ? parseInt(assignedTo) : null,
    progress: 0,
    status: "in-progress",
    createdAt: new Date().toLocaleDateString(),
  };
  state.tasks.push(task);
  task.status = computeStatus(task.id);
  return { ok: true, task };
}

function updateProgress(taskId, progress) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return;
  task.progress = Math.max(0, Math.min(100, parseInt(progress)));
  syncAndCascade(taskId);
}

function addDependency({ fromTaskId, toTaskId, type, threshold }) {
  fromTaskId = parseInt(fromTaskId);
  toTaskId   = parseInt(toTaskId);

  if (!fromTaskId || !toTaskId)     return { ok: false, error: "Select both tasks." };
  if (fromTaskId === toTaskId)      return { ok: false, error: "A task cannot depend on itself." };

  let thr = parseInt(threshold);
  if (type === "full") {
    thr = 100;
  } else {
    if (isNaN(thr) || thr < 1 || thr > 99)
      return { ok: false, error: "Partial threshold must be between 1–99." };
  }

  // Cycle detection using DFS
  if (hasCycle(toTaskId, fromTaskId))
    return { ok: false, error: "❌ Circular dependency detected (DFS)! This edge was rejected." };

  // Check duplicate
  if (state.dependencies.find(d => d.fromTaskId === fromTaskId && d.toTaskId === toTaskId))
    return { ok: false, error: "This dependency already exists." };

  const dep = {
    id: state.nextId++,
    fromTaskId, toTaskId, type,
    threshold: thr,
  };
  state.dependencies.push(dep);
  syncAndCascade(toTaskId);
  return { ok: true, dep };
}

function deleteTask(taskId) {
  state.tasks = state.tasks.filter(t => t.id !== taskId);
  state.dependencies = state.dependencies.filter(
    d => d.fromTaskId !== taskId && d.toTaskId !== taskId
  );
  render();
}

// ─── HELPERS ──────────────────────────────────────

function getTaskName(id)   { return state.tasks.find(t => t.id === id)?.title || `Task #${id}`; }
function getMemberName(id) { return state.users.find(u => u.id === id)?.name || "Unassigned"; }

function statusBadge(status) {
  return `<span class="badge badge-${status}">${status.replace("-", " ")}</span>`;
}

function priorityBadge(priority) {
  return `<span class="badge badge-${priority}">${priority}</span>`;
}

function progressBar(task) {
  return `
    <div class="progress-row"><span>${task.progress}% complete</span><span>${task.status}</span></div>
    <div class="progress-bar">
      <div class="progress-fill fill-${task.status}" style="width:${task.progress}%"></div>
    </div>`;
}

// ─── RENDER ADMIN ─────────────────────────────────

function renderAdmin() {
  const { bottlenecks, workload } = getInsights();
  const done    = state.tasks.filter(t => t.status === "done").length;
  const blocked = state.tasks.filter(t => t.status === "blocked").length;
  const active  = state.tasks.filter(t => t.status === "in-progress").length;
  const overloaded = Object.values(workload).filter(w => w.overloaded);

  let kpis = `
    <div class="kpi-card">
      <span class="kpi-label">Total Tasks</span>
      <span class="kpi-value">${state.tasks.length}</span>
      <span class="kpi-sub">${done} done · ${active} active · ${blocked} blocked</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Dependencies</span>
      <span class="kpi-value">${state.dependencies.length}</span>
      <span class="kpi-sub">Graph edges in the system</span>
    </div>`;

  if (bottlenecks.length > 0) {
    kpis += `
      <div class="kpi-card warn">
        <span class="kpi-label">🔥 Critical Bottleneck</span>
        <span class="kpi-value">"${bottlenecks[0].title}"</span>
        <span class="kpi-sub">Blocking ${bottlenecks[0].blocksCount} downstream task(s)</span>
      </div>`;
  }

  overloaded.forEach(w => {
    kpis += `
      <div class="kpi-card danger">
        <span class="kpi-label">⚠️ Member Overloaded</span>
        <span class="kpi-value">${w.name}</span>
        <span class="kpi-sub">${w.active} active tasks (limit: 3)</span>
      </div>`;
  });

  // Task options for dependency selects
  const taskOptions = state.tasks.map(t =>
    `<option value="${t.id}">${t.title}</option>`
  ).join("");

  const memberOptions = state.users.filter(u => u.role === "member").map(u =>
    `<option value="${u.id}">${u.name}</option>`
  ).join("");

  // Task cards
  const taskCards = state.tasks.length
    ? state.tasks.map(t => `
        <div class="task-item ${t.status} fade-in">
          <div class="task-top">
            <span class="task-name">${t.title}</span>
            <div style="display:flex;gap:0.3rem;flex-wrap:wrap;">
              ${statusBadge(t.status)}
              ${priorityBadge(t.priority)}
            </div>
          </div>
          <div class="task-meta">👤 ${getMemberName(t.assignedTo)} · 📅 ${t.createdAt}</div>
          ${progressBar(t)}
          ${t.description ? `<div class="task-meta" style="font-style:italic">${t.description}</div>` : ""}
          <button class="btn" style="font-size:0.75rem;padding:0.3rem 0.7rem;color:var(--danger);border-color:#fca5a5;" onclick="deleteTask(${t.id})">🗑 Remove</button>
        </div>`).join("")
    : `<div class="empty">No tasks yet. Create your first task →</div>`;

  // Dependency list
  const depList = state.dependencies.length
    ? state.dependencies.map(d => `
        <div class="dep-item">
          <span style="font-weight:600">${getTaskName(d.fromTaskId)}</span>
          <span class="dep-arrow">→</span>
          <span style="font-weight:600">${getTaskName(d.toTaskId)}</span>
          <span class="dep-type">${d.type === "full" ? "FULL" : `PARTIAL ${d.threshold}%`}</span>
        </div>`).join("")
    : `<div class="empty">No dependencies yet.</div>`;

  document.getElementById("view").innerHTML = `
    <div class="fade-in">
      <!-- KPI Row -->
      <div class="dash-header">${kpis}</div>

      <!-- Forms -->
      <div class="two-col">
        <!-- Create Task -->
        <div class="card">
          <h2>📋 Create Task</h2>
          <div class="form-group">
            <label>Task Title *</label>
            <input type="text" id="t-title" placeholder="e.g. Design API Schema">
          </div>
          <div class="form-group">
            <label>Description</label>
            <input type="text" id="t-desc" placeholder="Optional details...">
          </div>
          <div class="form-row">
            <div class="form-group">
              <label>Priority</label>
              <select id="t-priority">
                <option value="low">Low</option>
                <option value="medium" selected>Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            <div class="form-group">
              <label>Assign To</label>
              <select id="t-assign">
                <option value="">Unassigned</option>
                ${memberOptions}
              </select>
            </div>
          </div>
          <button class="btn btn-primary" onclick="handleCreateTask()">🚀 Deploy Task</button>
          <div id="task-alert" class="alert hidden"></div>
        </div>

        <!-- Dependency Engine -->
        <div class="card">
          <h2>🔗 Graph Dependency Engine</h2>
          <div class="form-row">
            <div class="form-group">
              <label>Parent Task (blocks)</label>
              <select id="dep-from">
                <option value="">Select...</option>
                ${taskOptions}
              </select>
            </div>
            <div class="form-group">
              <label>Child Task (blocked)</label>
              <select id="dep-to">
                <option value="">Select...</option>
                ${taskOptions}
              </select>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label>Dependency Type</label>
              <select id="dep-type" onchange="toggleThreshold()">
                <option value="partial">Partial (Threshold)</option>
                <option value="full">Full (100%)</option>
              </select>
            </div>
            <div class="form-group" id="threshold-group">
              <label>Threshold (%)</label>
              <input type="number" id="dep-threshold" value="50" min="1" max="99">
            </div>
          </div>
          <button class="btn btn-primary" onclick="handleAddDependency()">⚡ Create Dependency Edge</button>
          <div id="dep-alert" class="alert hidden"></div>

          <div class="dep-list">${depList}</div>
        </div>
      </div>

      <!-- Task Tracker -->
      <div class="card">
        <div class="section-header">
          <h2>🗃 Global Task Tracker</h2>
          <span class="task-meta">${state.tasks.length} task(s)</span>
        </div>
        <div class="task-grid">${taskCards}</div>
      </div>

      <!-- Dependency Graph Canvas -->
      <div class="card">
        <h2>🕸 Dependency Graph Visualization</h2>
        <canvas id="dep-graph-canvas" height="300"></canvas>
      </div>
    </div>`;

  drawGraph();
}

// ─── RENDER MEMBER ─────────────────────────────────

function renderMember() {
  // Simulate member 2 (Alice) as current user
  const me = state.users.find(u => u.id === 2);
  const myTasks = state.tasks.filter(t => t.assignedTo === me.id);
  const others  = state.tasks.filter(t => t.assignedTo !== me.id);

  const myTaskCards = myTasks.length
    ? myTasks.map(t => `
        <div class="task-item ${t.status} fade-in">
          <div class="task-top">
            <span class="task-name">${t.title}</span>
            ${statusBadge(t.status)}
          </div>
          <div class="task-meta">${priorityBadge(t.priority)} · ${t.createdAt}</div>
          ${progressBar(t)}
          ${t.status === "blocked"
            ? `<div class="alert alert-error">⚠️ Blocked by upstream dependency — update parent task first.</div>`
            : `<div>
                 <div class="progress-row" style="margin-bottom:0.4rem"><label>Adjust Progress</label><strong>${t.progress}%</strong></div>
                 <input type="range" min="0" max="100" value="${t.progress}"
                   oninput="updateProgress(${t.id}, this.value); render()">
               </div>`
          }
        </div>`).join("")
    : `<div class="empty">No tasks assigned to ${me.name} yet.</div>`;

  const systemCards = others.length
    ? others.map(t => `
        <div class="task-item ${t.status}">
          <div class="task-top">
            <span class="task-name">${t.title}</span>
            ${statusBadge(t.status)}
          </div>
          <div class="task-meta">👤 ${getMemberName(t.assignedTo)}</div>
          ${progressBar(t)}
        </div>`).join("")
    : `<div class="empty">No other tasks in system.</div>`;

  document.getElementById("view").innerHTML = `
    <div class="fade-in">
      <div class="dash-header">
        <div class="kpi-card">
          <span class="kpi-label">Logged in as</span>
          <span class="kpi-value">${me.name}</span>
          <span class="kpi-sub">${myTasks.length} assigned · ${myTasks.filter(t=>t.status==="done").length} done</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Skills</span>
          <span class="kpi-value" style="font-size:1rem">${me.skills.join(", ") || "—"}</span>
        </div>
      </div>

      <!-- Tabs -->
      <div class="tabs">
        <button class="tab-btn active" onclick="switchTab('my-tasks', this)">My Tasks (${myTasks.length})</button>
        <button class="tab-btn" onclick="switchTab('all-tasks', this)">All System Tasks (${others.length})</button>
      </div>

      <div id="my-tasks" class="tab-panel active">
        <div class="task-grid">${myTaskCards}</div>
      </div>

      <div id="all-tasks" class="tab-panel">
        <div class="task-grid">${systemCards}</div>
      </div>
    </div>`;
}

// ─── GRAPH CANVAS ─────────────────────────────────

function drawGraph() {
  const canvas = document.getElementById("dep-graph-canvas");
  if (!canvas || !state.tasks.length) return;

  const ctx = canvas.getContext("2d");
  canvas.width  = canvas.offsetWidth;
  canvas.height = 300;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (!state.tasks.length) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "14px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Create tasks to see the dependency graph", canvas.width / 2, 150);
    return;
  }

  // Lay out nodes in a simple row
  const nodeRadius = 30;
  const positions  = {};
  const cols       = Math.min(state.tasks.length, 5);
  const colW       = (canvas.width - 60) / cols;
  const rowH       = 140;

  state.tasks.forEach((t, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    positions[t.id] = {
      x: 30 + col * colW + colW / 2,
      y: 60 + row * rowH,
    };
  });

  // Draw edges
  state.dependencies.forEach(dep => {
    const from = positions[dep.fromTaskId];
    const to   = positions[dep.toTaskId];
    if (!from || !to) return;

    ctx.save();
    ctx.strokeStyle = dep.type === "full" ? "#4f46e5" : "#f59e0b";
    ctx.lineWidth   = 2;
    ctx.setLineDash(dep.type === "partial" ? [5, 4] : []);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();

    // Arrowhead
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    const ax = to.x - nodeRadius * Math.cos(angle);
    const ay = to.y - nodeRadius * Math.sin(angle);
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - 10 * Math.cos(angle - 0.4), ay - 10 * Math.sin(angle - 0.4));
    ctx.lineTo(ax - 10 * Math.cos(angle + 0.4), ay - 10 * Math.sin(angle + 0.4));
    ctx.closePath();
    ctx.fillStyle = dep.type === "full" ? "#4f46e5" : "#f59e0b";
    ctx.fill();

    // Threshold label
    const mx = (from.x + to.x) / 2;
    const my = (from.y + to.y) / 2;
    ctx.fillStyle = "#1e293b";
    ctx.font      = "bold 11px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(dep.type === "full" ? "FULL" : `${dep.threshold}%`, mx, my - 6);
    ctx.restore();
  });

  // Draw nodes
  state.tasks.forEach(t => {
    const pos    = positions[t.id];
    const colors = {
      "blocked":     { fill: "#fee2e2", stroke: "#ef4444", text: "#b91c1c" },
      "in-progress": { fill: "#ede9fe", stroke: "#4f46e5", text: "#4338ca" },
      "done":        { fill: "#d1fae5", stroke: "#10b981", text: "#065f46" },
    };
    const c = colors[t.status] || colors["in-progress"];

    ctx.save();
    // Node circle
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, nodeRadius, 0, 2 * Math.PI);
    ctx.fillStyle   = c.fill;
    ctx.strokeStyle = c.stroke;
    ctx.lineWidth   = 2.5;
    ctx.fill();
    ctx.stroke();

    // Progress arc overlay
    if (t.progress > 0) {
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, nodeRadius,
        -Math.PI / 2,
        -Math.PI / 2 + (2 * Math.PI * t.progress / 100));
      ctx.strokeStyle = c.stroke;
      ctx.lineWidth   = 4;
      ctx.globalAlpha = 0.4;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Label
    ctx.fillStyle   = c.text;
    ctx.font        = "bold 10px Inter, sans-serif";
    ctx.textAlign   = "center";
    ctx.textBaseline = "middle";
    const label = t.title.length > 9 ? t.title.slice(0, 8) + "…" : t.title;
    ctx.fillText(label, pos.x, pos.y);

    // Progress % below
    ctx.fillStyle = "#64748b";
    ctx.font      = "10px Inter, sans-serif";
    ctx.fillText(`${t.progress}%`, pos.x, pos.y + nodeRadius + 12);
    ctx.restore();
  });
}

// ─── HANDLERS ─────────────────────────────────────

function handleCreateTask() {
  const title    = document.getElementById("t-title").value;
  const desc     = document.getElementById("t-desc").value;
  const priority = document.getElementById("t-priority").value;
  const assignTo = document.getElementById("t-assign").value;

  const result = createTask({ title, description: desc, priority, assignedTo: assignTo });

  const alertEl = document.getElementById("task-alert");
  if (!result.ok) {
    alertEl.className = "alert alert-error";
    alertEl.textContent = result.error;
  } else {
    alertEl.className = "alert alert-success";
    alertEl.textContent = `✅ Task "${result.task.title}" created successfully!`;
    document.getElementById("t-title").value = "";
    document.getElementById("t-desc").value  = "";
    setTimeout(() => render(), 1200); // re-render after brief toast
  }
}

function handleAddDependency() {
  const fromTaskId  = document.getElementById("dep-from").value;
  const toTaskId    = document.getElementById("dep-to").value;
  const type        = document.getElementById("dep-type").value;
  const threshold   = document.getElementById("dep-threshold")?.value;

  const result = addDependency({ fromTaskId, toTaskId, type, threshold });

  const alertEl = document.getElementById("dep-alert");
  if (!result.ok) {
    alertEl.className = "alert alert-error";
    alertEl.textContent = result.error;
  } else {
    alertEl.className = "alert alert-success";
    alertEl.textContent = `✅ Dependency edge created (${type})!`;
    setTimeout(() => render(), 1200);
  }
}

function toggleThreshold() {
  const type  = document.getElementById("dep-type")?.value;
  const group = document.getElementById("threshold-group");
  if (!group) return;
  group.style.display = type === "full" ? "none" : "flex";
}

function switchTab(panelId, btn) {
  document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
  document.getElementById(panelId).classList.add("active");
  btn.classList.add("active");
}

// ─── ROLE SWITCH / MAIN RENDER ────────────────────

function setRole(role) {
  state.currentRole = role;
  document.querySelectorAll(".pill").forEach(p => {
    p.classList.toggle("active", p.dataset.role === role);
  });
  render();
}

function render() {
  if (state.currentRole === "admin") renderAdmin();
  else renderMember();
}

// ─── SEED DEMO DATA ───────────────────────────────

function seedDemo() {
  createTask({ title: "Design Schema",  description: "Plan DB tables", priority: "high",   assignedTo: 2 });
  createTask({ title: "Build REST API", description: "Implement endpoints", priority: "high", assignedTo: 2 });
  createTask({ title: "Frontend UI",    description: "React dashboard", priority: "medium", assignedTo: 3 });
  createTask({ title: "Write Tests",    description: "Unit + integration", priority: "low",  assignedTo: 4 });

  // Design Schema → Build REST API (full)
  addDependency({ fromTaskId: 1, toTaskId: 2, type: "full", threshold: 100 });
  // Build REST API → Frontend UI (partial 60%)
  addDependency({ fromTaskId: 2, toTaskId: 3, type: "partial", threshold: 60 });
  // Design Schema → Write Tests (partial 50%)
  addDependency({ fromTaskId: 1, toTaskId: 4, type: "partial", threshold: 50 });

  render();
}

// ─── INIT ─────────────────────────────────────────

document.addEventListener("DOMContentLoaded", () => {
  render();
});
