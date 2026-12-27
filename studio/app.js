const STATUS_COLORS = {
  idle: '#64748B',
  thinking: '#A855F7',
  coding: '#38BDF8',
  running: '#22D3EE',
  waiting: '#F59E0B',
  done: '#10B981',
  error: '#EF4444',
};

let ws = null;
let currentState = null;
let dragStart = null;

const $ = (id) => document.getElementById(id);

function connectWs() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws`);

  ws.onopen = () => {
    $('ws-badge').textContent = 'WS: Live';
    $('ws-badge').className = 'pill pill-green';
  };

  ws.onclose = () => {
    $('ws-badge').textContent = 'WS: Reconnecting...';
    $('ws-badge').className = 'pill pill-amber';
    setTimeout(connectWs, 1500);
  };

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'frame') {
      $('deck-screen').src = `data:image/png;base64,${msg.data}`;
    } else if (msg.type === 'state') {
      currentState = msg.data;
      renderState(currentState);
    }
  };
}

function sendVirtualEvent(event) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'virtual-event', event }));
  }
}

async function api(path, method = 'GET', body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

function renderState(s) {
  // Header badges
  const devBadge = $('device-badge');
  if (s.device.connected) {
    devBadge.textContent = `${s.device.model} (${s.device.serialPath || 'USB'})`;
    devBadge.className = 'pill pill-green';
  } else {
    devBadge.textContent = `Virtual Deck (${s.device.model})`;
    devBadge.className = 'pill pill-amber';
  }

  $('active-window-badge').textContent = `Window: ${s.activeWindow.appName || '—'}`;
  $('platform-badge').textContent = s.platform === 'win32' ? 'Windows' : s.platform === 'darwin' ? 'macOS' : s.platform;

  // Page buttons
  document.querySelectorAll('.page-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.page === s.activePage);
  });

  // LED button colors
  ['0', '1', '2', '3'].forEach((id) => {
    const el = $(`led-btn-${id}`);
    const col = s.ledColors?.[id] || '#334155';
    if (el) {
      el.style.background = col;
      el.style.boxShadow = `0 0 16px ${col}99`;
    }
  });

  // Sliders & toggles
  const bPct = Math.round((s.brightness ?? 0.85) * 100);
  $('bright-val').textContent = `${bPct}%`;
  if (document.activeElement !== $('bright-slider')) $('bright-slider').value = String(bPct);

  $('vol-val').textContent = s.telemetry.muted ? 'MUTED' : `${s.telemetry.volume}%`;
  if (document.activeElement !== $('vol-slider')) $('vol-slider').value = String(s.telemetry.volume);

  $('haptics-toggle').checked = Boolean(s.hapticsEnabled);
  $('autoswitch-toggle').checked = Boolean(s.autoSwitchEnabled);

  // Approval banner
  const banner = $('approval-banner');
  if (s.pendingApproval) {
    banner.classList.remove('hidden');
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
    $('banner-reject').onclick = () => api('/api/agents/approval/resolve', 'POST', { decision: 'rejected' });
    $('banner-approve').onclick = () => api('/api/agents/approval/resolve', 'POST', { decision: 'approved' });
  } else {
    banner.classList.add('hidden');
  }

  // Agents list
  const list = $('agents-list');
  if (!s.agents.length) {
    list.innerHTML = `<div class="sub">No active agents yet. Click "Simulate Agents" or connect via MCP!</div>`;
  } else {
    list.innerHTML = s.agents
      .map((a) => {
        const col = STATUS_COLORS[a.status] || '#94a3b8';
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
      .join('');
  }

  // Spotify / Media
  const m = s.media;
  $('spotify-mode-badge').textContent =
    s.config.spotifyConnected ? 'Spotify API Connected' : m.source === 'smtc' ? 'Windows SMTC Live' : m.source === 'applescript' ? 'macOS Spotify Live' : 'OS Media Ready';
  $('spotify-mode-badge').className =
    m.title || s.config.spotifyConnected ? 'pill pill-green' : 'pill pill-muted';

  $('media-title').textContent = m.title || 'Nothing Playing';
  $('media-artist').textContent = m.artist || 'Play any song in Spotify — cover art renders on the Loupedeck glass automatically.';
  $('media-album').textContent = m.album || '';

  if (m.artworkDataUrl && m.title) {
    $('media-art').src = m.artworkDataUrl;
    $('media-art').classList.remove('hidden');
    $('media-art-placeholder').classList.add('hidden');
  } else {
    $('media-art').classList.add('hidden');
    $('media-art-placeholder').classList.remove('hidden');
  }

  if (document.activeElement !== $('spotify-client-id') && s.config.spotifyClientId) {
    $('spotify-client-id').value = s.config.spotifyClientId;
  }
  $('spotify-disconnect-btn').classList.toggle('hidden', !s.config.spotifyConnected);
  $('spotify-redirect').textContent = `http://127.0.0.1:${s.serverPort}/api/spotify/callback`;

  // Auto-switch rules
  const rulesEl = $('rules-list');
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
    `
    )
    .join('');
  rulesEl.querySelectorAll('[data-del-rule]').forEach((btn) => {
    btn.onclick = () => {
      const next = (currentState.config.autoSwitchRules || []).filter(
        (r) => r.id !== btn.dataset.delRule
      );
      api('/api/config', 'POST', { autoSwitchRules: next });
    };
  });

  // Telemetry
  $('m-cpu').textContent = `${s.telemetry.cpuPercent}%`;
  $('m-ram').textContent = `${s.telemetry.ramPercent}%`;
  $('m-ram-sub').textContent = `${s.telemetry.ramUsedGb} / ${s.telemetry.ramTotalGb} GB`;
  $('m-gpu').textContent = s.telemetry.gpuPercent !== null ? `${s.telemetry.gpuPercent}%` : '—';
  $('m-gpu-sub').textContent =
    s.telemetry.gpuTempC !== null ? `${s.telemetry.gpuTempC}°C` : s.telemetry.gpuName || 'Unavailable';

  // Snippets
  $('mcp-snippet').textContent = JSON.stringify(
    {
      mcpServers: {
        'open-loupedeck': {
          url: `http://127.0.0.1:${s.serverPort}/mcp`,
        },
      },
    },
    null,
    2
  );
  $('curl-snippet').textContent =
    `curl -X POST http://127.0.0.1:${s.serverPort}/api/agents/my-agent -H "Content-Type: application/json" ` +
    `-d '{"name":"Claude Code","status":"coding","task":"Refactoring API","progress":65}'`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---- Wire Interactive Virtual Loupedeck Glass ----
const screen = $('deck-screen');
function screenCoords(e) {
  const rect = screen.getBoundingClientRect();
  return {
    x: Math.round(((e.clientX - rect.left) / rect.width) * 480),
    y: Math.round(((e.clientY - rect.top) / rect.height) * 270),
  };
}

screen.addEventListener('pointerdown', (e) => {
  const pt = screenCoords(e);
  dragStart = pt;
  sendVirtualEvent({ type: 'touchstart', x: pt.x, y: pt.y });
});

screen.addEventListener('pointerup', (e) => {
  const pt = screenCoords(e);
  sendVirtualEvent({ type: 'touchend', x: pt.x, y: pt.y });
  dragStart = null;
});

// Physical button clicks
document.querySelectorAll('[data-btn]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const id = btn.dataset.btn;
    sendVirtualEvent({ type: 'down', id });
    setTimeout(() => sendVirtualEvent({ type: 'up', id }), 80);
  });
});

// Dial step buttons & mouse-wheel rotation
document.querySelectorAll('.dial-step').forEach((btn) => {
  btn.addEventListener('click', () => {
    sendVirtualEvent({ type: 'rotate', id: btn.dataset.dial, delta: Number(btn.dataset.delta) });
  });
});

document.querySelectorAll('.dial-unit').forEach((unit) => {
  unit.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      sendVirtualEvent({
        type: 'rotate',
        id: unit.dataset.dial,
        delta: e.deltaY < 0 ? 1 : -1,
      });
    },
    { passive: false }
  );
});

// Page pills
document.querySelectorAll('.page-btn').forEach((btn) => {
  btn.addEventListener('click', () => api('/api/page', 'POST', { page: btn.dataset.page }));
});

// Media buttons
document.querySelectorAll('[data-media]').forEach((btn) => {
  btn.addEventListener('click', () => api(`/api/media/${btn.dataset.media}`, 'POST'));
});

// Sliders & toggles
$('bright-slider').addEventListener('input', (e) => {
  api('/api/brightness', 'POST', { brightness: Number(e.target.value) / 100 });
});

$('vol-slider').addEventListener('input', (e) => {
  api('/api/volume', 'POST', { volume: Number(e.target.value) });
});

$('haptics-toggle').addEventListener('change', (e) => {
  api('/api/config', 'POST', { hapticsEnabled: e.target.checked });
});

$('autoswitch-toggle').addEventListener('change', (e) => {
  api('/api/config', 'POST', { autoSwitchEnabled: e.target.checked });
});

$('test-buzz-btn').addEventListener('click', () => {
  api('/api/notify', 'POST', {
    title: 'Haptic Test',
    subtitle: 'OpenLoupe feels great!',
    haptic: 'double',
    accentColor: '#8B5CF6',
  });
});

// Agent simulator buttons
$('sim-agents-btn').addEventListener('click', async () => {
  await api('/api/agents/antigravity', 'POST', {
    name: 'Antigravity',
    status: 'coding',
    task: 'Building Loupedeck RGB565 engine',
    model: 'Gemini',
    progress: 78,
  });
  await api('/api/agents/claude-code', 'POST', {
    name: 'Claude Code',
    status: 'thinking',
    task: 'Reviewing PR #42 security checks',
    model: 'Opus',
    progress: 42,
  });
  await api('/api/agents/codex-ci', 'POST', {
    name: 'Codex Runner',
    status: 'done',
    task: 'All 48 unit tests passed',
    progress: 100,
  });
  await api('/api/page', 'POST', { page: 'agents' });
});

$('sim-approval-btn').addEventListener('click', async () => {
  await api('/api/agents/approval', 'POST', {
    agentId: 'antigravity',
    agentName: 'Antigravity',
    title: 'Deploy v0.1.0 to GitHub?',
    description: 'Push open-loupedeck release & trigger macOS/Windows CI',
    timeoutSec: 60,
    async: true,
  });
});

$('clear-agents-btn').addEventListener('click', async () => {
  if (!currentState) return;
  for (const a of currentState.agents) {
    if (a.status === 'done' || a.status === 'error') {
      await api(`/api/agents/${encodeURIComponent(a.id)}`, 'DELETE');
    }
  }
});

// Spotify OAuth
$('spotify-connect-btn').addEventListener('click', async () => {
  const clientId = $('spotify-client-id').value.trim();
  if (!clientId) {
    alert('Enter your Spotify App Client ID first (from developer.spotify.com).');
    return;
  }
  const out = await api('/api/spotify/auth-url', 'POST', { clientId });
  if (out.url) {
    window.open(out.url, '_blank', 'width=520,height=720');
  } else {
    alert(out.error || 'Could not start Spotify auth');
  }
});

$('spotify-disconnect-btn').addEventListener('click', () => api('/api/spotify/disconnect', 'POST'));

// Add auto-switch rule
$('add-rule-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pattern = $('rule-pattern').value.trim();
  const page = $('rule-page').value;
  if (!pattern || !currentState) return;
  const rules = [
    ...(currentState.config.autoSwitchRules || []),
    { id: `rule-${Date.now()}`, pattern, page, enabled: true },
  ];
  await api('/api/config', 'POST', { autoSwitchRules: rules });
  $('rule-pattern').value = '';
});

connectWs();
