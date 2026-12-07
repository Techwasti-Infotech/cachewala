import { formatBytes, getProviderSpec } from '@cachewala/core';
import { createCacheAdapter } from './adapters/index.js';
import { loadState, saveState } from './storage.js';

const root = document.getElementById('popup-root');
let state;

async function init() {
  state = await loadState();
  document.documentElement.dataset.theme = state.theme || 'dark';
  await renderPopup();
}

function withBridgeDefaults(conn) {
  return {
    ...conn,
    bridgeUrl: conn.bridgeUrl || state.bridgeDefaults?.url || 'http://127.0.0.1:4777',
    bridgeToken: conn.bridgeToken || state.bridgeDefaults?.token || ''
  };
}

async function renderPopup() {
  const active =
    state.connections.find((c) => c.id === state.activeConnectionId) || state.connections[0];
  const spec = getProviderSpec(active?.provider);

  root.innerHTML = `
    <header class="popup-header">
      <div class="brand">
        <span class="brand-mark">⚡</span>
        <div>
          <div class="brand-title">CacheWala</div>
          <div class="brand-sub">Universal Cache Explorer</div>
        </div>
      </div>
      <div class="popup-actions-top">
        <button id="btn-sidepanel" class="btn btn-sm btn-ghost" title="Open in Side Panel">Side Panel</button>
        <button id="btn-explorer" class="btn btn-sm btn-primary">Full Explorer ↗</button>
      </div>
    </header>

    <section class="popup-section">
      <label class="field-label" for="conn-select">Active Connection</label>
      <div class="row-gap">
        <select id="conn-select" class="input">
          ${state.connections
            .map(
              (c) =>
                `<option value="${escapeHtml(c.id)}" ${c.id === active?.id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(getProviderSpec(c.provider)?.shortName || c.provider)})</option>`
            )
            .join('')}
        </select>
        <button id="btn-ping" class="btn btn-sm btn-secondary">Ping</button>
      </div>
      <div id="conn-status" class="status-pill muted">
        ${spec ? `${escapeHtml(spec.name)}${active?.readOnly ? ' · 🔒 Read-Only' : ''}` : 'Ready'}
      </div>
    </section>

    <section class="popup-section">
      <div class="mini-kpis" id="mini-kpis">
        <div class="mini-kpi"><span>Keys</span><strong id="kpi-keys">—</strong></div>
        <div class="mini-kpi"><span>Memory</span><strong id="kpi-mem">—</strong></div>
        <div class="mini-kpi"><span>Hit Rate</span><strong id="kpi-hit">—</strong></div>
      </div>
    </section>

    <section class="popup-section">
      <label class="field-label" for="quick-key">Quick Key Lookup</label>
      <form id="quick-lookup-form" class="row-gap">
        <input id="quick-key" class="input mono" placeholder="e.g. user:1001:profile" />
        <button type="submit" class="btn btn-sm btn-secondary">Get</button>
      </form>
      <pre id="quick-result" class="code-preview muted">Enter a key name to inspect its value immediately.</pre>
    </section>
  `;

  document.getElementById('conn-select')?.addEventListener('change', async (e) => {
    state.activeConnectionId = e.target.value;
    await saveState(state);
    await renderPopup();
  });

  document.getElementById('btn-explorer')?.addEventListener('click', () => {
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      chrome.tabs.create({ url: chrome.runtime.getURL('app.html') });
      window.close();
    } else {
      window.open('./app.html', '_blank');
    }
  });

  document.getElementById('btn-sidepanel')?.addEventListener('click', async () => {
    if (typeof chrome !== 'undefined' && chrome.sidePanel && chrome.windows) {
      const win = await chrome.windows.getCurrent();
      await chrome.sidePanel.open({ windowId: win.id });
      window.close();
    } else {
      window.open('./app.html?mode=sidepanel', '_blank');
    }
  });

  document.getElementById('btn-ping')?.addEventListener('click', () => refreshStatus(active));
  document.getElementById('quick-lookup-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = document.getElementById('quick-key').value.trim();
    const out = document.getElementById('quick-result');
    if (!key) return;
    out.textContent = 'Fetching...';
    try {
      const adapter = createCacheAdapter(withBridgeDefaults(active));
      const detail = await adapter.getKeyDetail(key);
      if (!detail) {
        out.textContent = `(nil) Key "${key}" not found`;
      } else {
        out.textContent =
          typeof detail.value === 'string'
            ? detail.value
            : JSON.stringify(detail.value, null, 2);
      }
    } catch (err) {
      out.textContent = `Error: ${err.message}`;
    }
  });

  await refreshStatus(active);
}

async function refreshStatus(active) {
  if (!active) return;
  const pill = document.getElementById('conn-status');
  const kpiKeys = document.getElementById('kpi-keys');
  const kpiMem = document.getElementById('kpi-mem');
  const kpiHit = document.getElementById('kpi-hit');
  try {
    const adapter = createCacheAdapter(withBridgeDefaults(active));
    const [ping, stats] = await Promise.all([adapter.ping(), adapter.getStats()]);
    pill.className = 'status-pill ok';
    pill.textContent = `Connected (${ping.latencyMs} ms)${active.readOnly ? ' · 🔒 Read-Only' : ''}`;
    kpiKeys.textContent = stats.totalKeys !== undefined ? String(stats.totalKeys) : '—';
    kpiMem.textContent = formatBytes(stats.usedMemoryBytes);
    kpiHit.textContent = stats.hitRatePercent !== undefined ? `${stats.hitRatePercent}%` : '—';
  } catch (err) {
    pill.className = 'status-pill err';
    pill.textContent = err.message;
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

init();
