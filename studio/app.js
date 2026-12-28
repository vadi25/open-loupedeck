const STATUS_COLORS = {
  idle: "#64748B",
  thinking: "#A855F7",
  coding: "#38BDF8",
  running: "#22D3EE",
  waiting: "#F59E0B",
  done: "#10B981",
  error: "#EF4444",
};

let ws = null;
let currentState = null;
let studioMode = "edit"; // 'edit' | 'play'
let selectedSlot = 0;
let dragFromSlot = null;
let lastRenderedPageId = null;

const $ = (id) => document.getElementById(id);

function connectWs() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${proto}//${location.host}/ws`);

  ws.onopen = () => {
    $("ws-badge").textContent = "WS: Live";
    $("ws-badge").className = "pill pill-green";
  };
  ws.onclose = () => {
    $("ws-badge").textContent = "WS: Reconnecting...";
    $("ws-badge").className = "pill pill-amber";
    setTimeout(connectWs, 1500);
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === "frame") {
      $("deck-screen").src = `data:image/png;base64,${msg.data}`;
    } else if (msg.type === "state") {
      currentState = msg.data;
      renderState(currentState);
    }
  };
}

function sendWs(payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function api(path, method = "GET", body) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

function getActivePageObj() {
  if (!currentState?.pages) return null;
  return (
    currentState.pages.find((p) => p.id === currentState.activePage) ||
    currentState.pages[0]
  );
}

// Build 15 interactive 5x3 slot cells over the live deck canvas
function initSlotOverlay() {
  const overlay = $("slot-overlay");
  overlay.innerHTML = "";
  for (let slot = 0; slot < 15; slot++) {
    const cell = document.createElement("div");
    cell.className = "slot-cell";
    cell.dataset.slot = String(slot);
    cell.draggable = true;
    cell.innerHTML = `<span class="slot-idx">${slot + 1}</span>`;

    cell.addEventListener("click", () => {
      if (studioMode === "play") {
        sendWs({ type: "press-slot", slot });
      } else {
        selectSlot(slot);
      }
    });

    cell.addEventListener("dblclick", () => {
      // Double-click triggers the key even in edit mode!
      sendWs({ type: "press-slot", slot });
    });

    cell.addEventListener("dragstart", (e) => {
      if (studioMode !== "edit") {
        e.preventDefault();
        return;
      }
      dragFromSlot = slot;
      e.dataTransfer.effectAllowed = "move";
    });

    cell.addEventListener("dragover", (e) => {
      if (
        studioMode !== "edit" ||
        dragFromSlot === null ||
        dragFromSlot === slot
      )
        return;
      e.preventDefault();
      cell.classList.add("drag-over");
    });

    cell.addEventListener("dragleave", () =>
      cell.classList.remove("drag-over"),
    );

    cell.addEventListener("drop", async (e) => {
      e.preventDefault();
      cell.classList.remove("drag-over");
      if (
        studioMode !== "edit" ||
        dragFromSlot === null ||
        dragFromSlot === slot
      )
        return;
      const page = getActivePageObj();
      if (!page) return;
      await api(
        `/api/layout/pages/${encodeURIComponent(page.id)}/swap`,
        "POST",
        {
          fromSlot: dragFromSlot,
          toSlot: slot,
        },
      );
      selectSlot(slot);
      dragFromSlot = null;
    });

    overlay.appendChild(cell);
  }
  updateSlotSelectionUI();
}

function updateSlotSelectionUI() {
  document.querySelectorAll(".slot-cell").forEach((el) => {
    el.classList.toggle("selected", Number(el.dataset.slot) === selectedSlot);
  });
}

function selectSlot(slot) {
  selectedSlot = slot;
  updateSlotSelectionUI();
  loadSlotIntoEditor();
}

function loadSlotIntoEditor() {
  const page = getActivePageObj();
  if (!page) return;
  const key = page.keys[selectedSlot] || { kind: "empty" };
  const row = Math.floor(selectedSlot / 5) + 1;
  const col = (selectedSlot % 5) + 1;
  $("insp-heading").textContent =
    `Key #${selectedSlot + 1} (Row ${row}, Col ${col})`;
  $("insp-sub").textContent = `Page: ${page.name} · Drag keys on grid to swap`;

  $("ed-kind").value = key.kind || "empty";
  $("ed-label").value = key.label || "";
  $("ed-subtitle").value = key.subtitle || "";
  $("ed-icon").value = key.icon || "";
  $("ed-color").value = key.color || "";
  if (key.color && /^#[0-9a-f]{6}$/i.test(key.color)) {
    $("ed-color-picker").value = key.color;
  }
  renderParamFields(key.kind || "empty", key.params || {});
}

function renderParamFields(kind, params = {}) {
  const box = $("ed-param-box");
  box.innerHTML = "";

  if (kind === "nav-page") {
    const pages = currentState?.pages || [];
    const opts = pages
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}" ${params.page === p.id ? "selected" : ""}>${escapeHtml(p.name)}</option>`,
      )
      .join("");
    box.innerHTML = `<label><span>Target Page</span><select id="param-page">${opts}</select></label>`;
  } else if (kind === "open-url") {
    box.innerHTML = `<label><span>URL to Open</span><input id="param-url" type="text" value="${escapeHtml(params.url || "https://")}" placeholder="https://github.com" /></label>`;
  } else if (kind === "run-command") {
    box.innerHTML = `<label><span>Shell Command</span><input id="param-command" type="text" value="${escapeHtml(params.command || "")}" placeholder="e.g. code . or calc" /></label>`;
  } else if (kind === "webhook") {
    box.innerHTML = `
      <label><span>Webhook URL</span><input id="param-url" type="text" value="${escapeHtml(params.url || "")}" placeholder="https://..." /></label>
      <label><span>Method</span><select id="param-method"><option ${params.method === "GET" ? "selected" : ""}>GET</option><option ${params.method !== "GET" ? "selected" : ""}>POST</option></select></label>
    `;
  } else if (kind === "agent-slot") {
    box.innerHTML = `
      <div class="field-grid-2">
        <label><span>Agent Slot Index (0-9)</span><input id="param-index" type="number" min="0" max="9" value="${params.index ?? 0}" /></label>
        <label><span>Or Specific Agent ID</span><input id="param-agentId" type="text" value="${escapeHtml(params.agentId || "")}" placeholder="optional" /></label>
      </div>
    `;
  } else if (kind === "spotify-device-slot") {
    box.innerHTML = `<label><span>Device Slot Index (0-9)</span><input id="param-index" type="number" min="0" max="9" value="${params.index ?? 0}" /></label>`;
  } else if (kind === "media-seek") {
    box.innerHTML = `<label><span>Seek Delta (seconds)</span><input id="param-deltaSec" type="number" value="${params.deltaSec ?? 15}" /></label>`;
  } else if (kind === "volume-step" || kind === "spotify-vol-step") {
    box.innerHTML = `<label><span>Volume Delta (%)</span><input id="param-delta" type="number" value="${params.delta ?? 10}" /></label>`;
  } else if (kind === "brightness-step") {
    box.innerHTML = `<label><span>Brightness Delta (-1..1)</span><input id="param-delta" type="number" step="0.05" value="${params.delta ?? 0.15}" /></label>`;
  }
}

function collectParamsFromForm(kind) {
  const p = {};
  if (kind === "nav-page") p.page = $("param-page")?.value;
  else if (kind === "open-url") p.url = $("param-url")?.value.trim();
  else if (kind === "run-command") p.command = $("param-command")?.value.trim();
  else if (kind === "webhook") {
    p.url = $("param-url")?.value.trim();
    p.method = $("param-method")?.value || "POST";
  } else if (kind === "agent-slot") {
    p.index = Number($("param-index")?.value ?? 0);
    const aid = $("param-agentId")?.value.trim();
    if (aid) p.agentId = aid;
  } else if (kind === "spotify-device-slot") {
    p.index = Number($("param-index")?.value ?? 0);
  } else if (kind === "media-seek") {
    p.deltaSec = Number($("param-deltaSec")?.value ?? 15);
  } else if (
    kind === "volume-step" ||
    kind === "spotify-vol-step" ||
    kind === "brightness-step"
  ) {
    p.delta = Number($("param-delta")?.value ?? 10);
  }
  return Object.keys(p).length ? p : undefined;
}

function renderState(s) {
  const devBadge = $("device-badge");
  if (s.device.connected) {
    devBadge.textContent = `${s.device.model} (${s.device.serialPath || "USB"})`;
    devBadge.className = "pill pill-green";
  } else {
    devBadge.textContent = `Virtual Deck (${s.device.model})`;
    devBadge.className = "pill pill-amber";
  }
  $("active-window-badge").textContent =
    `Window: ${s.activeWindow.appName || "—"}`;
  $("platform-badge").textContent =
    s.platform === "win32"
      ? "Windows"
      : s.platform === "darwin"
        ? "macOS"
        : s.platform;

  // Dynamic page pills
  const pillsEl = $("page-pills");
  pillsEl.innerHTML = (s.pages || [])
    .map(
      (p) =>
        `<button class="page-btn ${p.id === s.activePage ? "active" : ""}" data-page="${escapeHtml(p.id)}">${escapeHtml(p.name)}</button>`,
    )
    .join("");
  pillsEl.querySelectorAll(".page-btn").forEach((btn) => {
    btn.onclick = () => api("/api/page", "POST", { page: btn.dataset.page });
  });

  // Rule page dropdown
  const rulePageEl = $("rule-page");
  if (rulePageEl.options.length !== (s.pages || []).length) {
    rulePageEl.innerHTML = (s.pages || [])
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`,
      )
      .join("");
  }

  // Active page dial2 indicator & page settings
  const activePage = getActivePageObj();
  if (activePage) {
    const isSpotDial = activePage.dial2Mode === "spotify-volume";
    $("dial2-label").textContent = isSpotDial
      ? "Lower · Spotify Vol"
      : "Lower · Brightness";
    $("dial2-ring").classList.toggle("spot-active", isSpotDial);
    $("cur-page-name").textContent = activePage.name;
    $("page-dial2-mode").value = activePage.dial2Mode || "brightness";
    $("delete-page-btn").disabled = activePage.id === "home";

    if (lastRenderedPageId !== activePage.id) {
      lastRenderedPageId = activePage.id;
      loadSlotIntoEditor();
    }
  }

  // LED button colors
  ["0", "1", "2", "3"].forEach((id) => {
    const el = $(`led-btn-${id}`);
    const col = s.ledColors?.[id] || "#334155";
    if (el) {
      el.style.background = col;
      el.style.boxShadow = `0 0 16px ${col}99`;
    }
  });

  // Sliders & toggles
  const bPct = Math.round((s.brightness ?? 0.85) * 100);
  $("bright-val").textContent = `${bPct}%`;
  if (document.activeElement !== $("bright-slider"))
    $("bright-slider").value = String(bPct);

  $("vol-val").textContent = s.telemetry.muted
    ? "MUTED"
    : `${s.telemetry.volume}%`;
  if (document.activeElement !== $("vol-slider"))
    $("vol-slider").value = String(s.telemetry.volume);

  const spotVol = s.media?.spotifyVolume ?? 80;
  $("spot-vol-val").textContent = `${spotVol}%`;
  if (document.activeElement !== $("spot-vol-slider"))
    $("spot-vol-slider").value = String(spotVol);

  $("haptics-toggle").checked = Boolean(s.hapticsEnabled);
  $("autoswitch-toggle").checked = Boolean(s.autoSwitchEnabled);

  // Approval banner
  const banner = $("approval-banner");
  if (s.pendingApproval) {
    banner.classList.remove("hidden");
    banner.innerHTML = `
      <div>
        <strong>${escapeHtml(s.pendingApproval.agentName)}: ${escapeHtml(s.pendingApproval.title)}</strong>
        <div class="sub">${escapeHtml(s.pendingApproval.description)}</div>
      </div>
      <div class="btn-row">
        <button class="btn btn-red btn-sm" id="banner-reject">Reject</button>
        <button class="btn btn-green btn-sm" id="banner-approve">Approve</button>
      </div>
    `;
    $("banner-reject").onclick = () =>
      api("/api/agents/approval/resolve", "POST", { decision: "rejected" });
    $("banner-approve").onclick = () =>
      api("/api/agents/approval/resolve", "POST", { decision: "approved" });
  } else {
    banner.classList.add("hidden");
  }

  // Agents list
  const list = $("agents-list");
  if (!s.agents.length) {
    list.innerHTML = `<div class="sub">No active agents yet. Click "Simulate Agents" or connect via MCP!</div>`;
  } else {
    list.innerHTML = s.agents
      .map((a) => {
        const col = STATUS_COLORS[a.status] || "#94a3b8";
        return `
          <div class="agent-row">
            <div class="agent-left">
              <span class="status-dot" style="background:${col};box-shadow:0 0 8px ${col}"></span>
              <div>
                <div class="agent-name">${escapeHtml(a.name)}</div>
                <div class="agent-task">${escapeHtml(a.task)}</div>
              </div>
            </div>
            <span class="agent-status" style="color:${col}">${escapeHtml(a.status)}</span>
          </div>
        `;
      })
      .join("");
  }

  // Spotify & Devices
  const m = s.media;
  $("spotify-mode-badge").textContent = s.config.spotifyConnected
    ? `Spotify API${m.deviceName ? ` · ${m.deviceName}` : ""}`
    : m.source === "smtc"
      ? "Windows SMTC Live"
      : m.source === "applescript"
        ? "macOS Spotify"
        : "OS Media Ready";
  $("spotify-mode-badge").className =
    m.title || s.config.spotifyConnected
      ? "pill pill-green"
      : "pill pill-muted";

  $("media-title").textContent = m.title || "Nothing Playing";
  $("media-artist").textContent =
    m.artist ||
    "Play a song in Spotify — live cover art renders on key #1 automatically.";
  $("media-album").textContent = m.album || "";

  if (m.artworkDataUrl && m.title) {
    $("media-art").src = m.artworkDataUrl;
    $("media-art").classList.remove("hidden");
    $("media-art-placeholder").classList.add("hidden");
  } else {
    $("media-art").classList.add("hidden");
    $("media-art-placeholder").classList.remove("hidden");
  }

  const devEl = $("spotify-devices-list");
  if (s.spotifyDevices && s.spotifyDevices.length > 0) {
    devEl.innerHTML = s.spotifyDevices
      .map(
        (d) => `
        <button class="device-chip ${d.isActive ? "active" : ""}" data-transfer="${escapeHtml(d.id)}">
          <span>${escapeHtml(d.name)}</span>
          <span class="sub">(${escapeHtml(d.type)}${d.volumePercent !== null ? ` · ${d.volumePercent}%` : ""})</span>
        </button>
      `,
      )
      .join("");
    devEl.querySelectorAll("[data-transfer]").forEach((btn) => {
      btn.onclick = () =>
        api("/api/spotify/transfer", "POST", {
          deviceId: btn.dataset.transfer,
        });
    });
  } else if (s.config.spotifyConnected) {
    devEl.innerHTML = `<div class="sub">No active Spotify Connect speakers found right now. Wake your Sonos or Spotify app and click Refresh Speakers.</div>`;
  } else {
    devEl.innerHTML = `<div class="sub">Connect Spotify Web API below to list and switch Sonos / MacBook / PC / iPhone speakers directly from the deck!</div>`;
  }

  if (
    document.activeElement !== $("spotify-client-id") &&
    s.config.spotifyClientId
  ) {
    $("spotify-client-id").value = s.config.spotifyClientId;
  }
  $("spotify-disconnect-btn").classList.toggle(
    "hidden",
    !s.config.spotifyConnected,
  );
  $("spotify-redirect").textContent =
    `http://127.0.0.1:${s.serverPort}/api/spotify/callback`;

  // Auto-switch rules
  const rulesEl = $("rules-list");
  rulesEl.innerHTML = (s.config.autoSwitchRules || [])
    .map(
      (r) => `
      <div class="rule-row">
        <div>
          <span class="rule-pattern">${escapeHtml(r.pattern)}</span>
          <span> → <strong>${escapeHtml(r.page)}</strong></span>
        </div>
        <button class="btn btn-secondary btn-sm" data-del-rule="${escapeHtml(r.id)}">Remove</button>
      </div>
    `,
    )
    .join("");
  rulesEl.querySelectorAll("[data-del-rule]").forEach((btn) => {
    btn.onclick = () => {
      const next = (currentState.config.autoSwitchRules || []).filter(
        (r) => r.id !== btn.dataset.delRule,
      );
      api("/api/config", "POST", { autoSwitchRules: next });
    };
  });

  // Telemetry
  $("m-cpu").textContent = `${s.telemetry.cpuPercent}%`;
  $("m-ram").textContent = `${s.telemetry.ramPercent}%`;
  $("m-ram-sub").textContent =
    `${s.telemetry.ramUsedGb} / ${s.telemetry.ramTotalGb} GB`;
  $("m-gpu").textContent =
    s.telemetry.gpuPercent !== null ? `${s.telemetry.gpuPercent}%` : "—";
  $("m-gpu-sub").textContent =
    s.telemetry.gpuTempC !== null
      ? `${s.telemetry.gpuTempC}°C`
      : s.telemetry.gpuName || "Unavailable";

  // MCP Snippet
  $("mcp-snippet").textContent = JSON.stringify(
    {
      mcpServers: {
        "open-loupedeck": {
          url: `http://127.0.0.1:${s.serverPort}/mcp`,
        },
      },
    },
    null,
    2,
  );
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ---- Wire Studio Events ----
$("mode-edit-btn").onclick = () => {
  studioMode = "edit";
  $("mode-edit-btn").classList.add("active");
  $("mode-play-btn").classList.remove("active");
  $("slot-overlay").classList.remove("play-mode");
};

$("mode-play-btn").onclick = () => {
  studioMode = "play";
  $("mode-play-btn").classList.add("active");
  $("mode-edit-btn").classList.remove("active");
  $("slot-overlay").classList.add("play-mode");
};

$("ed-kind").addEventListener("change", (e) => {
  renderParamFields(e.target.value, {});
});

$("ed-color-picker").addEventListener("input", (e) => {
  $("ed-color").value = e.target.value.toUpperCase();
});

document.querySelectorAll("[data-pick-icon]").forEach((btn) => {
  btn.onclick = () => {
    $("ed-icon").value = btn.dataset.pickIcon;
  };
});

$("key-editor-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const page = getActivePageObj();
  if (!page) return;
  const kind = $("ed-kind").value;
  const payload = {
    kind,
    label: $("ed-label").value.trim() || undefined,
    subtitle: $("ed-subtitle").value.trim() || undefined,
    icon: $("ed-icon").value.trim() || undefined,
    color: $("ed-color").value.trim() || undefined,
    params: collectParamsFromForm(kind),
  };
  await api(
    `/api/layout/pages/${encodeURIComponent(page.id)}/keys/${selectedSlot}`,
    "PUT",
    payload,
  );
});

$("ed-trigger-btn").onclick = () =>
  sendWs({ type: "press-slot", slot: selectedSlot });

$("ed-clear-btn").onclick = async () => {
  const page = getActivePageObj();
  if (!page) return;
  await api(
    `/api/layout/pages/${encodeURIComponent(page.id)}/keys/${selectedSlot}`,
    "DELETE",
  );
  loadSlotIntoEditor();
};

$("reset-layout-btn").onclick = async () => {
  if (!confirm("Reset all pages and 5×3 keys back to default layouts?")) return;
  await api("/api/layout/reset", "POST");
  lastRenderedPageId = null;
};

$("add-page-btn").onclick = async () => {
  const name = prompt("New 5×3 page name (e.g. Dev, Streaming, Home):");
  if (!name || !name.trim()) return;
  const id = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, "-");
  await api("/api/layout/pages", "POST", {
    id,
    name: name.trim(),
    ledColor: "#8B5CF6",
    dial2Mode: "brightness",
  });
  await api("/api/page", "POST", { page: id });
};

$("page-dial2-mode").addEventListener("change", async (e) => {
  const page = getActivePageObj();
  if (!page) return;
  await api("/api/layout/pages", "POST", {
    id: page.id,
    name: page.name,
    ledColor: page.ledColor,
    dial2Mode: e.target.value,
  });
});

$("delete-page-btn").onclick = async () => {
  const page = getActivePageObj();
  if (!page || page.id === "home") return;
  if (!confirm(`Delete page "${page.name}"?`)) return;
  await api(`/api/layout/pages/${encodeURIComponent(page.id)}`, "DELETE");
};

// Physical buttons & dials
document.querySelectorAll("[data-btn]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const id = btn.dataset.btn;
    sendWs({ type: "virtual-event", event: { type: "down", id } });
    setTimeout(
      () => sendWs({ type: "virtual-event", event: { type: "up", id } }),
      80,
    );
  });
});
document.querySelectorAll(".dial-step").forEach((btn) => {
  btn.addEventListener("click", () => {
    sendWs({
      type: "virtual-event",
      event: {
        type: "rotate",
        id: btn.dataset.dial,
        delta: Number(btn.dataset.delta),
      },
    });
  });
});
document.querySelectorAll(".dial-unit").forEach((unit) => {
  unit.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      sendWs({
        type: "virtual-event",
        event: {
          type: "rotate",
          id: unit.dataset.dial,
          delta: e.deltaY < 0 ? 1 : -1,
        },
      });
    },
    { passive: false },
  );
});

// Media & Spotify Controls
document.querySelectorAll("[data-media]").forEach((btn) => {
  btn.addEventListener("click", () =>
    api(`/api/media/${btn.dataset.media}`, "POST"),
  );
});
$("refresh-devices-btn").onclick = () => api("/api/spotify/devices");
$("spotify-connect-btn").onclick = async () => {
  const clientId = $("spotify-client-id").value.trim();
  if (!clientId) {
    alert(
      "Enter your Spotify App Client ID first (from developer.spotify.com/dashboard).",
    );
    return;
  }
  const out = await api("/api/spotify/auth-url", "POST", { clientId });
  if (out.url) window.open(out.url, "_blank", "width=520,height=720");
  else alert(out.error || "Could not start Spotify auth");
};
$("spotify-disconnect-btn").onclick = () =>
  api("/api/spotify/disconnect", "POST");

// Sliders & toggles
$("bright-slider").addEventListener("input", (e) =>
  api("/api/brightness", "POST", { brightness: Number(e.target.value) / 100 }),
);
$("vol-slider").addEventListener("input", (e) =>
  api("/api/volume", "POST", { volume: Number(e.target.value) }),
);
$("spot-vol-slider").addEventListener("input", (e) =>
  api("/api/spotify/volume", "POST", { volume: Number(e.target.value) }),
);
$("haptics-toggle").addEventListener("change", (e) =>
  api("/api/config", "POST", { hapticsEnabled: e.target.checked }),
);
$("autoswitch-toggle").addEventListener("change", (e) =>
  api("/api/config", "POST", { autoSwitchEnabled: e.target.checked }),
);
$("test-buzz-btn").onclick = () =>
  api("/api/notify", "POST", {
    title: "Haptic Test",
    subtitle: "OpenLoupe",
    haptic: "double",
    accentColor: "#8B5CF6",
  });

// Agent simulator
$("sim-agents-btn").onclick = async () => {
  await api("/api/agents/antigravity", "POST", {
    name: "Antigravity",
    status: "coding",
    task: "5x3 Grid Engine",
    progress: 82,
  });
  await api("/api/agents/claude-code", "POST", {
    name: "Claude Code",
    status: "thinking",
    task: "Review PR #42",
    progress: 45,
  });
  await api("/api/agents/codex-ci", "POST", {
    name: "Codex CLI",
    status: "done",
    task: "Tests passed",
    progress: 100,
  });
  await api("/api/page", "POST", { page: "agents" });
};
$("sim-approval-btn").onclick = () =>
  api("/api/agents/approval", "POST", {
    agentId: "antigravity",
    agentName: "Antigravity",
    title: "Deploy v0.2?",
    description: "Push OpenLoupe release",
    timeoutSec: 60,
    async: true,
  });
$("clear-agents-btn").onclick = async () => {
  if (!currentState) return;
  for (const a of currentState.agents) {
    if (a.status === "done" || a.status === "error") {
      await api(`/api/agents/${encodeURIComponent(a.id)}`, "DELETE");
    }
  }
};

// Auto-switch rule form
$("add-rule-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pattern = $("rule-pattern").value.trim();
  const page = $("rule-page").value;
  if (!pattern || !currentState) return;
  const rules = [
    ...(currentState.config.autoSwitchRules || []),
    { id: `rule-${Date.now()}`, pattern, page, enabled: true },
  ];
  await api("/api/config", "POST", { autoSwitchRules: rules });
  $("rule-pattern").value = "";
});

initSlotOverlay();
connectWs();
