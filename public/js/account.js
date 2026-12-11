(() => {
  const statusArea = document.getElementById("statusArea");

  // --- tiny fetch helpers ---

  async function apiGet(path) {
    const r = await fetch(path);
    return r.json();
  }
  async function apiPost(path, body) {
    const r = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return r.json().catch(() => ({}));
  }
  async function apiDelete(path) {
    const r = await fetch(path, { method: "DELETE" });
    return r.json().catch(() => ({}));
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function formatDate(s) {
    if (!s) return "never used";
    return new Date(s).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  }

  function render(templateId) {
    const tpl = document.getElementById(templateId);
    statusArea.innerHTML = "";
    statusArea.appendChild(tpl.content.cloneNode(true));
  }

  // --- entry point ---

  async function refreshStatus(recheck = false) {
    let status;
    try {
      status = await apiGet("/auth/status" + (recheck ? "?recheck=1" : ""));
    } catch {
      status = { loggedIn: false };
    }
    if (status.loggedIn) renderAccount(status);
    else renderLogin(status, recheck);
  }

  // === logged-out: host is not signed in ==================================

  function renderLogin(status, rechecked) {
    render("tpl-login");

    const btn = document.getElementById("recheckBtn");
    const result = document.getElementById("loginResult");

    if (rechecked) {
      result.textContent = "Still not signed in on the host.";
      result.style.color = "var(--color-error)";
      result.classList.remove("hidden");
    }

    btn.addEventListener("click", () => {
      btn.disabled = true;
      btn.textContent = "Checking…";
      refreshStatus(true);
    });

    const loginBtn = document.getElementById("loginBtn");
    loginBtn.addEventListener("click", async () => {
      loginBtn.disabled = true;
      loginBtn.textContent = "Waiting for sign-in…";
      result.textContent = "Finish the Google sign-in in the window that opened on the server.";
      result.style.color = "";
      result.classList.remove("hidden");
      await apiPost("/auth/login").catch(() => {});
      for (let i = 0; i < 100; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const s = await apiGet("/auth/status?recheck=1").catch(() => ({}));
        if (s.loggedIn) return refreshStatus();
      }
      loginBtn.disabled = false;
      loginBtn.textContent = "Sign in with Google";
      result.textContent = "Timed out waiting for sign-in. Try again.";
    });
  }  // === logged-in: account info + API keys =================================

  function renderAccount(status) {
    render("tpl-account");

    document.getElementById("accountEmail").textContent = "Signed in with Google (shared host login)";
    const orgEl = document.getElementById("accountOrg");
    orgEl.textContent = ` · the agy CLI does not reveal which Google account · checked ${new Date().toLocaleTimeString()}`;

    document.getElementById("recheckBtn").addEventListener("click", (e) => {
      e.currentTarget.disabled = true;
      refreshStatus(true);
    });

    document.getElementById("logoutBtn").addEventListener("click", async (e) => {
      if (!confirm("This signs the whole server host out of Antigravity, so every account here stops working until someone runs agy login again. Continue?")) return;
      e.currentTarget.disabled = true;
      await apiPost("/auth/logout").catch(() => {});
      refreshStatus(true);
    });

    loadApiKeys();

    document.getElementById("createApiKeyBtn").addEventListener("click", createApiKey);
    document.getElementById("apiKeyNameInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") createApiKey();
    });
  }

  async function loadApiKeys() {
    const list = document.getElementById("apiKeyList");
    if (!list) return;
    list.innerHTML = "";

    let rows = [];
    try {
      ({ rows } = await apiGet("/auth/api-keys"));
    } catch {
      list.innerHTML = `<div class="key-empty">Failed to load keys.</div>`;
      return;
    }

    if (!rows.length) {
      list.innerHTML = `<div class="key-empty">No API keys yet.</div>`;
      return;
    }

    for (const row of rows) {
      const el = document.createElement("div");
      el.className = "key-row";
      el.innerHTML = `
        <span class="key-meta">
          <span class="key-prefix">${escapeHtml(row.key_prefix)}…</span>
          <span class="key-name">${escapeHtml(row.name)}</span>
          <div class="key-used">Last used ${formatDate(row.last_used_at)}</div>
        </span>
        <button type="button" class="btn btn-ghost btn-sm" data-id="${row.id}">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m-8 0 1 12a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1l1-12"/></svg>
          Revoke
        </button>
      `;
      list.appendChild(el);
    }

    list.querySelectorAll("button[data-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Revoke this API key? Clients using it will immediately lose access.")) return;
        btn.disabled = true;
        await apiDelete(`/auth/api-keys/${btn.dataset.id}`).catch(() => {});
        document.getElementById("logoutBtn").addEventListener("click", async (e) => {
      if (!confirm("This signs the whole server host out of Antigravity, so every account here stops working until someone runs agy login again. Continue?")) return;
      e.currentTarget.disabled = true;
      await apiPost("/auth/logout").catch(() => {});
      refreshStatus(true);
    });

    loadApiKeys();
      });
    });
  }

  async function createApiKey() {
    const input = document.getElementById("apiKeyNameInput");
    const btn = document.getElementById("createApiKeyBtn");
    const box = document.getElementById("newApiKeyBox");

    btn.disabled = true;
    try {
      const created = await apiPost("/auth/api-keys", { name: input.value.trim() });
      input.value = "";
      box.classList.remove("hidden");
      box.innerHTML = `
        <div class="warn">Save this now — it won't be shown again.</div>
        <div class="key-value-row">
          <code>${escapeHtml(created.key)}</code>
          <button type="button" class="btn btn-ghost btn-sm" id="copyNewKeyBtn">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 9h10v10H9V9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>
            <span>Copy</span>
          </button>
        </div>
      `;
      const copyBtn = document.getElementById("copyNewKeyBtn");
      copyBtn.addEventListener("click", async () => {
        const ok = await copyText(created.key);
        copyBtn.querySelector("span").textContent = ok ? "Copied" : "Select & copy manually";
      });
      document.getElementById("logoutBtn").addEventListener("click", async (e) => {
      if (!confirm("This signs the whole server host out of Antigravity, so every account here stops working until someone runs agy login again. Continue?")) return;
      e.currentTarget.disabled = true;
      await apiPost("/auth/logout").catch(() => {});
      refreshStatus(true);
    });

    loadApiKeys();
    } finally {
      btn.disabled = false;
    }
  }

  refreshStatus();
})();
