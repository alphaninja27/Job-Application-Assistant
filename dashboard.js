const appsBody = document.querySelector("#appsBody");
const emptyState = document.querySelector("#emptyState");
const appsTable = document.querySelector("#appsTable");
const searchInput = document.querySelector("#searchInput");
const statusFilter = document.querySelector("#statusFilter");
const addManualBtn = document.querySelector("#addManual");
const exportCsvBtn = document.querySelector("#exportCsv");
const modal = document.querySelector("#modal");
const modalForm = document.querySelector("#modalForm");
const modalCancel = document.querySelector("#modalCancel");
const modalTitle = document.querySelector("#modalTitle");

const STATUS_LABELS = {
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected"
};

const STATUS_CLASSES = {
  applied: "status-applied",
  interview: "status-interview",
  offer: "status-offer",
  rejected: "status-rejected"
};

let applications = [];

async function loadApplications() {
  const result = await chrome.storage.local.get("applications");
  applications = result.applications || [];
  render();
}

function render() {
  const query = searchInput.value.toLowerCase();
  const statusVal = statusFilter.value;

  const filtered = applications.filter(app => {
    const matchesSearch =
      !query ||
      app.company.toLowerCase().includes(query) ||
      app.role.toLowerCase().includes(query);

    const matchesStatus = !statusVal || app.status === statusVal;

    return matchesSearch && matchesStatus;
  });

  appsBody.innerHTML = "";

  const sorted = [...filtered].sort(
    (a, b) => new Date(b.date) - new Date(a.date)
  );

  sorted.forEach(app => {
    const tr = document.createElement("tr");

    tr.innerHTML = `
      <td>${escHtml(app.company)}</td>
      <td>${escHtml(app.role)}</td>
      <td>${escHtml(app.platform || "—")}</td>
      <td>${formatDate(app.date)}</td>
      <td><span class="status-badge ${STATUS_CLASSES[app.status] || ""}">${STATUS_LABELS[app.status] || app.status}</span></td>
      <td class="actions-cell">
        <select class="status-select" data-id="${app.id}" title="Update status">
          ${Object.entries(STATUS_LABELS).map(([val, label]) =>
            `<option value="${val}"${app.status === val ? " selected" : ""}>${label}</option>`
          ).join("")}
        </select>
        <button class="btn-icon edit-btn" data-id="${app.id}" title="Edit">✏️</button>
        <button class="btn-icon delete-btn" data-id="${app.id}" title="Delete">🗑️</button>
        ${app.url ? `<a class="btn-icon" href="${escHtml(app.url)}" target="_blank" title="Open">🔗</a>` : ""}
      </td>
    `;

    appsBody.appendChild(tr);
  });

  const hasRows = sorted.length > 0;
  appsTable.hidden = !hasRows;
  emptyState.hidden = hasRows;

  updateStats();
}

function updateStats() {
  document.querySelector("#statTotal").textContent = applications.length;
  document.querySelector("#statInterview").textContent =
    applications.filter(a => a.status === "interview").length;
  document.querySelector("#statOffer").textContent =
    applications.filter(a => a.status === "offer").length;
  document.querySelector("#statRejected").textContent =
    applications.filter(a => a.status === "rejected").length;
}

async function saveApplications() {
  await chrome.storage.local.set({ applications });
}

function openModal(app = null) {
  modalTitle.textContent = app ? "Edit application" : "Add application";
  document.querySelector("#editId").value = app?.id || "";
  document.querySelector("#mCompany").value = app?.company || "";
  document.querySelector("#mRole").value = app?.role || "";
  document.querySelector("#mPlatform").value = app?.platform || "";
  document.querySelector("#mUrl").value = app?.url || "";
  document.querySelector("#mDate").value = app?.date || todayIso();
  document.querySelector("#mStatus").value = app?.status || "applied";
  document.querySelector("#mNotes").value = app?.notes || "";
  modal.hidden = false;
}

function closeModal() {
  modal.hidden = true;
  modalForm.reset();
}

addManualBtn.addEventListener("click", () => openModal());
modalCancel.addEventListener("click", closeModal);

modal.addEventListener("click", e => {
  if (e.target === modal) closeModal();
});

modalForm.addEventListener("submit", async e => {
  e.preventDefault();

  const id = document.querySelector("#editId").value || crypto.randomUUID();
  const existing = applications.findIndex(a => a.id === id);

  const app = {
    id,
    company: document.querySelector("#mCompany").value.trim(),
    role: document.querySelector("#mRole").value.trim(),
    platform: document.querySelector("#mPlatform").value.trim(),
    url: document.querySelector("#mUrl").value.trim(),
    date: document.querySelector("#mDate").value || todayIso(),
    status: document.querySelector("#mStatus").value,
    notes: document.querySelector("#mNotes").value.trim()
  };

  if (existing >= 0) {
    applications[existing] = app;
  } else {
    applications.unshift(app);
  }

  await saveApplications();
  closeModal();
  render();
});

appsBody.addEventListener("change", async e => {
  if (!e.target.classList.contains("status-select")) return;

  const id = e.target.dataset.id;
  const app = applications.find(a => a.id === id);

  if (app) {
    app.status = e.target.value;
    await saveApplications();
    render();
  }
});

appsBody.addEventListener("click", async e => {
  const editBtn = e.target.closest(".edit-btn");
  const deleteBtn = e.target.closest(".delete-btn");

  if (editBtn) {
    const app = applications.find(a => a.id === editBtn.dataset.id);
    if (app) openModal(app);
  }

  if (deleteBtn) {
    const id = deleteBtn.dataset.id;
    if (confirm("Delete this application?")) {
      applications = applications.filter(a => a.id !== id);
      await saveApplications();
      render();
    }
  }
});

searchInput.addEventListener("input", render);
statusFilter.addEventListener("change", render);

exportCsvBtn.addEventListener("click", () => {
  const headers = ["Company", "Role", "Platform", "Date", "Status", "URL", "Notes"];
  const rows = applications.map(a => [
    a.company, a.role, a.platform || "", a.date, a.status, a.url || "", a.notes || ""
  ]);

  const csv = [headers, ...rows]
    .map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(","))
    .join("\n");

  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "applications.csv";
  a.click();
  URL.revokeObjectURL(url);
});

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d) ? iso : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

loadApplications();
