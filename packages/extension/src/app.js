import {
  PROVIDER_CATALOG,
  analyzeKeyspace,
  buildKeyTree,
  buildTunnelHint,
  formatBytes,
  formatCliCommand,
  formatTtl,
  getProviderSpec,
  isDestructiveCommand,
  tryFormatJson
} from '@cachewala/core';
import { createCacheAdapter } from './adapters/index.js';
import { loadState, saveState, stripSecretsForExport } from './storage.js';

const root = document.getElementById('app-root');
const isSidePanel = new URLSearchParams(location.search).get('mode') === 'sidepanel';

let state = {
  theme: 'dark',
  activeConnectionId: 'demo-sandbox',
  bridgeDefaults: { url: 'http://127.0.0.1:4777', token: '' },
  connections: []
};

/** @type {Map<string, any>} */
const adapterCache = new Map();

const ui = {
  tab: 'explorer', // 'explorer' | 'monitor' | 'cli' | 'setup'
  viewMode: 'tree', // 'tree' | 'flat'
  pattern: '*',
  typeFilter: 'all',
  cursor: '0',
  keys: [],
  totalEstimate: undefined,
  selectedKeys: new Set(),
  collapsedFolders: new Set(),
  activeKey: null,
  activeDetail: null,
  editDraft: '',
  ttlDraft: '',
  stats: null,
  slowlog: [],
  events: [],
  pingLatencyMs: null,
  statusError: '',
  loadingKeys: false,
  loadingDetail: false,
  cliHistory: [],
  cliHistoryIndex: -1,
  cliLines: [
    '⚡ CacheWala Interactive Console. Type a command (e.g. PING, DBSIZE, INFO, GET user:1001:profile).'
  ],
  monitorIntervalMs: 0,
  watchingKey: false,
  testConnStatus: '',
  modal: null, // null | { type: 'connection', editId?: string } | { type: 'newKey' } | { type: 'cloneKey' } | { type: 'bulkTtl' } | { type: 'confirmDestructive', command: string }
  toast: ''
};

let monitorTimer = null;
let watchTimer = null;
let toastTimer = null;

function showToast(msg) {
  ui.toast = msg;
  render();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    ui.toast = '';
    render();
  }, 2800);
}

function getActiveConnection() {
  return (
    state.connections.find((c) => c.id === state.activeConnectionId) || state.connections[0] || null
  );
}

function getAdapter(conn = getActiveConnection()) {
  if (!conn) return null;
  const effective = {
    ...conn,
    bridgeUrl: conn.bridgeUrl || state.bridgeDefaults?.url || 'http://127.0.0.1:4777',
    bridgeToken: conn.bridgeToken || state.bridgeDefaults?.token || ''
  };
  const cacheKey = JSON.stringify(effective);
  if (!adapterCache.has(cacheKey)) {
    adapterCache.set(cacheKey, createCacheAdapter(effective));
  }
  return adapterCache.get(cacheKey);
}

async function selectConnection(id) {
  stopKeyWatch();
  state.activeConnectionId = id;
  await saveState(state);
  ui.keys = [];
  ui.cursor = '0';
  ui.activeKey = null;
  ui.activeDetail = null;
  ui.selectedKeys.clear();
  ui.statusError = '';
  ui.pingLatencyMs = null;
  await refreshAll();
}

function stopKeyWatch() {
  ui.watchingKey = false;
  clearInterval(watchTimer);
  watchTimer = null;
}

function toggleKeyWatch() {
  if (ui.watchingKey) {
    stopKeyWatch();
    render();
    return;
  }
  if (!ui.activeKey) return;
  ui.watchingKey = true;
  watchTimer = setInterval(async () => {
    if (!ui.watchingKey || !ui.activeKey || ui.tab !== 'explorer') return;
    const editor = document.getElementById('value-editor');
    if (document.activeElement === editor) return;
    await openKeyDetail(ui.activeKey, { silent: true });
  }, 2000);
  render();
}

async function refreshAll() {
  const conn = getActiveConnection();
  if (!conn) return render();
  await Promise.all([refreshPingAndStats(), scanKeys(true)]);
  if (ui.tab === 'monitor') {
    await refreshMonitor();
  }
}

async function refreshPingAndStats() {
  const adapter = getAdapter();
  if (!adapter) return;
  try {
    const [ping, stats] = await Promise.all([adapter.ping(), adapter.getStats()]);
    ui.pingLatencyMs = ping.latencyMs;
    ui.stats = stats;
    ui.statusError = '';
  } catch (err) {
    ui.statusError = err.message;
    ui.stats = null;
  }
  render();
}

async function scanKeys(reset = true) {
  const adapter = getAdapter();
  if (!adapter) return;
  ui.loadingKeys = true;
  render();
  try {
    const res = await adapter.scanKeys({
      cursor: reset ? '0' : ui.cursor,
      pattern: ui.pattern || '*',
      count: 100
    });
    ui.cursor = res.cursor ?? '0';
    ui.totalEstimate = res.totalEstimate;
    if (reset) {
      ui.keys = res.keys || [];
    } else {
      const seen = new Set(ui.keys.map((k) => k.key));
      for (const item of res.keys || []) {
        if (!seen.has(item.key)) ui.keys.push(item);
      }
    }
    ui.statusError = '';
  } catch (err) {
    ui.statusError = err.message;
  } finally {
    ui.loadingKeys = false;
    render();
  }
}

async function openKeyDetail(key, { silent = false } = {}) {
  const adapter = getAdapter();
  if (!adapter) return;
  if (ui.activeKey !== key) {
    stopKeyWatch();
  }
  ui.activeKey = key;
  if (!silent) {
    ui.loadingDetail = true;
    render();
  }
  try {
    const detail = await adapter.getKeyDetail(key);
    ui.activeDetail = detail;
    if (detail) {
      if (typeof detail.value === 'string') {
        const parsed = tryFormatJson(detail.value);
        ui.editDraft = parsed.isJson ? parsed.formatted : detail.value;
      } else {
        ui.editDraft = JSON.stringify(detail.value, null, 2);
      }
      ui.ttlDraft = detail.ttl >= 0 ? String(detail.ttl) : '';
    }
  } catch (err) {
    if (!silent) showToast(`Failed to load key: ${err.message}`);
  } finally {
    ui.loadingDetail = false;
    render();
  }
}

async function saveActiveKey() {
  const adapter = getAdapter();
  if (!adapter || !ui.activeDetail) return;
  try {
    let parsedValue = ui.editDraft;
    if (ui.activeDetail.type !== 'string') {
      parsedValue = JSON.parse(ui.editDraft);
    }
    const ttl = ui.ttlDraft.trim() === '' ? -1 : Number(ui.ttlDraft);
    await adapter.setKey({
      key: ui.activeDetail.key,
      type: ui.activeDetail.type,
      value: parsedValue,
      ttl: Number.isFinite(ttl) ? ttl : -1
    });
    showToast(`Saved "${ui.activeDetail.key}"`);
    await openKeyDetail(ui.activeDetail.key);
    await scanKeys(true);
  } catch (err) {
    showToast(`Save failed: ${err.message}`);
  }
}

async function applyTtl(ttlSeconds) {
  const adapter = getAdapter();
  if (!adapter || !ui.activeDetail) return;
  try {
    await adapter.updateTtl(ui.activeDetail.key, ttlSeconds);
    showToast(ttlSeconds === -1 ? 'Removed TTL (persisted)' : `Set TTL to ${ttlSeconds}s`);
    await openKeyDetail(ui.activeDetail.key);
    await scanKeys(true);
  } catch (err) {
    showToast(err.message);
  }
}

async function deleteKey(key) {
  const adapter = getAdapter();
  if (!adapter) return;
  try {
    await adapter.deleteKey(key);
    if (ui.activeKey === key) {
      ui.activeKey = null;
      ui.activeDetail = null;
    }
    ui.selectedKeys.delete(key);
    showToast(`Deleted "${key}"`);
    await scanKeys(true);
  } catch (err) {
    showToast(`Delete failed: ${err.message}`);
  }
}

async function bulkDeleteSelected() {
  if (ui.selectedKeys.size === 0) return;
  const targets = Array.from(ui.selectedKeys);
  for (const k of targets) {
    await deleteKey(k);
  }
}

async function bulkApplyTtl(ttlSeconds) {
  if (ui.selectedKeys.size === 0) return;
  const adapter = getAdapter();
  if (!adapter) return;
  let updated = 0;
  for (const k of Array.from(ui.selectedKeys)) {
    try {
      await adapter.updateTtl(k, ttlSeconds);
      updated += 1;
    } catch (err) {
      showToast(`Bulk TTL failed on ${k}: ${err.message}`);
      return;
    }
  }
  showToast(`Updated TTL for ${updated} key(s)`);
  await scanKeys(true);
}

function exportKeysJson() {
  const filtered = getFilteredKeys();
  const payload = JSON.stringify(filtered, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cachewala-keys-${getActiveConnection()?.name?.replace(/\W+/g, '-') || 'export'}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Exported ${filtered.length} scanned key(s)`);
}

async function switchDatabase(dbIndex) {
  const conn = getActiveConnection();
  if (!conn) return;
  conn.db = Number(dbIndex);
  adapterCache.clear();
  await saveState(state);
  ui.activeKey = null;
  ui.activeDetail = null;
  ui.selectedKeys.clear();
  await refreshAll();
  showToast(`Switched to db${conn.db}`);
}

async function refreshMonitor() {
  const adapter = getAdapter();
  if (!adapter) return;
  try {
    const [stats, slowlog, events] = await Promise.all([
      adapter.getStats(),
      adapter.getSlowlog(25).catch(() => []),
      adapter.getMonitorEvents().catch(() => [])
    ]);
    ui.stats = stats;
    ui.slowlog = slowlog;
    ui.events = events;
    render();
  } catch (err) {
    ui.statusError = err.message;
    render();
  }
}

function setMonitorInterval(ms) {
  ui.monitorIntervalMs = ms;
  clearInterval(monitorTimer);
  monitorTimer = null;
  if (ms > 0) {
    monitorTimer = setInterval(() => {
      if (ui.tab === 'monitor') refreshMonitor();
    }, ms);
  }
  render();
}

async function runCliCommand(raw, allowDestructive = false) {
  const cmd = raw.trim();
  if (!cmd) return;
  const adapter = getAdapter();
  if (!adapter) return;

  if (!allowDestructive && isDestructiveCommand(cmd)) {
    ui.modal = { type: 'confirmDestructive', command: cmd };
    render();
    return;
  }

  ui.cliHistory.unshift(cmd);
  if (ui.cliHistory.length > 50) ui.cliHistory.length = 50;
  ui.cliHistoryIndex = -1;
  ui.cliLines.push(`> ${cmd}`);

  try {
    const res = await adapter.executeCommand(cmd, { allowDestructive });
    const formatted =
      typeof res.output === 'string' ? res.output : JSON.stringify(res.output, null, 2);
    ui.cliLines.push(`${formatted}  (${res.durationMs} ms)`);
  } catch (err) {
    ui.cliLines.push(`ERR: ${err.message}`);
  }
  render();
  const outEl = document.getElementById('cli-output');
  if (outEl) outEl.scrollTop = outEl.scrollHeight;
}

function getFilteredKeys() {
  if (ui.typeFilter === 'all') return ui.keys;
  return ui.keys.filter((k) => k.type === ui.typeFilter);
}

function renderKeyTreeNode(node, depth = 0) {
  const foldersHtml = node.children
    .map((child) => {
      const collapsed = ui.collapsedFolders.has(child.prefix);
      return `
        <div class="tree-folder" style="margin-left:${depth > 0 ? 10 : 0}px">
          <div class="tree-folder-hdr" data-folder="${escapeHtml(child.prefix)}">
            <span>${collapsed ? '▸' : '▾'} 📁 ${escapeHtml(child.name)}</span>
            <span class="badge">${child.count}</span>
          </div>
          ${collapsed ? '' : renderKeyTreeNode(child, depth + 1)}
        </div>
      `;
    })
    .join('');

  const itemsHtml = node.items
    .map(
      (entry) => `
      <div class="key-row ${ui.activeKey === entry.key ? 'selected' : ''}" data-key="${escapeHtml(entry.key)}" style="padding-left:${depth > 0 ? 18 : 8}px">
        <div class="key-row-left">
          <input type="checkbox" class="key-check" data-check-key="${escapeHtml(entry.key)}" ${ui.selectedKeys.has(entry.key) ? 'checked' : ''} />
          <span class="badge type-${escapeHtml(entry.type)}">${escapeHtml(entry.type)}</span>
          <span class="key-name" title="${escapeHtml(entry.key)}">${escapeHtml(entry.key)}</span>
        </div>
        <span class="muted" style="font-size:11px">${escapeHtml(entry.ttl >= 0 ? formatTtl(entry.ttl) : '∞')}</span>
      </div>
    `
    )
    .join('');

  return foldersHtml + itemsHtml;
}

function renderInspector() {
  const conn = getActiveConnection();
  if (!ui.activeKey) {
    return `
      <div class="inspector-pane">
        <div class="panel-card" style="margin:auto; max-width:440px; text-align:center;">
          <h3 style="margin:0">Select a key to inspect</h3>
          <p class="muted" style="margin:0">
            Browse keys by namespace tree on the left, filter by glob pattern (<code>user:*</code>),
            or create a new key. JSON strings are auto-formatted.
          </p>
          <div class="row-gap" style="justify-content:center; margin-top:6px">
            <button class="btn btn-primary" id="btn-new-key-empty" ${conn?.readOnly ? 'disabled' : ''}>+ New Key</button>
            <button class="btn btn-secondary" id="btn-refresh-empty">Refresh Keys</button>
          </div>
        </div>
      </div>
    `;
  }

  if (ui.loadingDetail) {
    return `<div class="inspector-pane"><p class="muted">Loading ${escapeHtml(ui.activeKey)}...</p></div>`;
  }

  if (!ui.activeDetail) {
    return `<div class="inspector-pane"><p class="muted">Key "${escapeHtml(ui.activeKey)}" no longer exists.</p></div>`;
  }

  const d = ui.activeDetail;
  const spec = getProviderSpec(conn?.provider);
  const canEdit = spec?.capabilities.edit && !conn?.readOnly;
  const jsonCheck = typeof d.value === 'string' ? tryFormatJson(d.value) : { isJson: false };

  return `
    <div class="inspector-pane">
      <div class="inspector-header">
        <div style="min-width:0; flex:1">
          <div class="row-gap wrap">
            <span class="badge type-${escapeHtml(d.type)}">${escapeHtml(d.type)}</span>
            <strong class="mono" style="word-break:break-all">${escapeHtml(d.key)}</strong>
          </div>
          <div class="muted" style="font-size:11.5px; margin-top:3px">
            TTL: <strong>${escapeHtml(formatTtl(d.ttl))}</strong> · Size: <strong>${escapeHtml(formatBytes(d.sizeBytes))}</strong>
          </div>
        </div>
        <div class="row-gap wrap">
          <button class="btn btn-sm ${ui.watchingKey ? 'btn-primary' : ''}" id="btn-watch-key" title="Auto-refresh this key every 2s">
            ${ui.watchingKey ? '● Watching 2s' : 'Watch 2s'}
          </button>
          <button class="btn btn-sm" id="btn-copy-key">Copy Key</button>
          <button class="btn btn-sm" id="btn-copy-cli">Copy CLI</button>
          <button class="btn btn-sm" id="btn-clone-key" ${!canEdit ? 'disabled' : ''}>Clone</button>
          ${jsonCheck.isJson ? '<button class="btn btn-sm" id="btn-prettify-json">Format JSON</button>' : ''}
          <button class="btn btn-sm btn-danger" id="btn-delete-key" ${!canEdit ? 'disabled' : ''}>Delete</button>
        </div>
      </div>

      ${
        spec?.capabilities.ttl
          ? `
        <div class="row-gap wrap">
          <span class="field-label">TTL (sec):</span>
          <input id="ttl-input" class="input mono" style="width:110px" placeholder="-1 (∞)" value="${escapeHtml(ui.ttlDraft)}" ${!canEdit ? 'disabled' : ''} />
          <button class="btn btn-sm" data-ttl-preset="60" ${!canEdit ? 'disabled' : ''}>1m</button>
          <button class="btn btn-sm" data-ttl-preset="300" ${!canEdit ? 'disabled' : ''}>5m</button>
          <button class="btn btn-sm" data-ttl-preset="3600" ${!canEdit ? 'disabled' : ''}>1h</button>
          <button class="btn btn-sm" data-ttl-preset="86400" ${!canEdit ? 'disabled' : ''}>24h</button>
          <button class="btn btn-sm" data-ttl-preset="-1" ${!canEdit ? 'disabled' : ''}>Persist ∞</button>
        </div>
      `
          : ''
      }

      <div class="inspector-body">
        ${renderStructuredPreview(d)}
        <label class="field-label">Value Editor ${d.type !== 'string' ? '(JSON structure)' : jsonCheck.isJson ? '(JSON detected)' : ''}</label>
        <textarea id="value-editor" class="value-textarea" ${!canEdit ? 'readonly' : ''}>${escapeHtml(ui.editDraft)}</textarea>
      </div>

      <div class="row-gap" style="justify-content:space-between">
        <span class="muted" style="font-size:11.5px">
          ${conn?.readOnly ? '🔒 Read-Only Safe Mode is active — edits are disabled.' : 'Edit value above and click Save Changes.'}
        </span>
        <button class="btn btn-primary" id="btn-save-key" ${!canEdit ? 'disabled' : ''}>Save Changes</button>
      </div>
    </div>
  `;
}

function renderStructuredPreview(detail) {
  if (detail.type === 'hash' && detail.value && typeof detail.value === 'object') {
    const entries = Object.entries(detail.value);
    return `
      <table class="data-table">
        <thead><tr><th>Field</th><th>Value</th></tr></thead>
        <tbody>
          ${entries.map(([k, v]) => `<tr><td class="mono">${escapeHtml(k)}</td><td class="mono">${escapeHtml(v)}</td></tr>`).join('')}
        </tbody>
      </table>
    `;
  }
  if (detail.type === 'zset' && Array.isArray(detail.value)) {
    return `
      <table class="data-table">
        <thead><tr><th>Member</th><th>Score</th></tr></thead>
        <tbody>
          ${detail.value.map((r) => `<tr><td class="mono">${escapeHtml(r.member)}</td><td class="mono">${escapeHtml(r.score)}</td></tr>`).join('')}
        </tbody>
      </table>
    `;
  }
  if ((detail.type === 'list' || detail.type === 'set') && Array.isArray(detail.value)) {
    return `
      <table class="data-table">
        <thead><tr><th>#</th><th>Item</th></tr></thead>
        <tbody>
          ${detail.value.map((v, idx) => `<tr><td>${idx}</td><td class="mono">${escapeHtml(v)}</td></tr>`).join('')}
        </tbody>
      </table>
    `;
  }
  return '';
}

function renderExplorerTab() {
  const conn = getActiveConnection();
  const spec = getProviderSpec(conn?.provider);
  const filtered = getFilteredKeys();
  const tree = buildKeyTree(filtered, ':');

  return `
    <div class="explorer-grid">
      <div class="keys-pane">
        <div class="pane-toolbar">
          <form id="scan-form" class="row-gap">
            <input id="pattern-input" class="input mono" value="${escapeHtml(ui.pattern)}" placeholder="Pattern e.g. user:* (press /)" />
            ${
              spec?.capabilities.databases
                ? `<select id="db-select" class="input mono" style="width:78px" title="Select database index">
                    ${Array.from({ length: 16 }, (_, i) => `<option value="${i}" ${(conn?.db ?? 0) === i ? 'selected' : ''}>db${i}</option>`).join('')}
                   </select>`
                : ''
            }
            <button type="submit" class="btn btn-secondary">Scan</button>
          </form>
          <div class="row-gap wrap" style="justify-content:space-between">
            <div class="row-gap">
              <select id="type-filter" class="input" style="width:100px">
                <option value="all" ${ui.typeFilter === 'all' ? 'selected' : ''}>All types</option>
                <option value="string" ${ui.typeFilter === 'string' ? 'selected' : ''}>string</option>
                <option value="hash" ${ui.typeFilter === 'hash' ? 'selected' : ''}>hash</option>
                <option value="list" ${ui.typeFilter === 'list' ? 'selected' : ''}>list</option>
                <option value="set" ${ui.typeFilter === 'set' ? 'selected' : ''}>set</option>
                <option value="zset" ${ui.typeFilter === 'zset' ? 'selected' : ''}>zset</option>
                <option value="json" ${ui.typeFilter === 'json' ? 'selected' : ''}>json</option>
              </select>
              <button class="btn btn-sm" id="btn-toggle-view">${ui.viewMode === 'tree' ? 'Tree' : 'Flat'}</button>
            </div>
            <div class="row-gap">
              ${
                ui.selectedKeys.size > 0
                  ? `<button class="btn btn-sm" id="btn-bulk-ttl" ${conn?.readOnly ? 'disabled' : ''}>TTL (${ui.selectedKeys.size})</button>
                     <button class="btn btn-sm btn-danger" id="btn-bulk-delete" ${conn?.readOnly ? 'disabled' : ''}>Del (${ui.selectedKeys.size})</button>`
                  : ''
              }
              <button class="btn btn-sm btn-primary" id="btn-new-key" ${conn?.readOnly ? 'disabled' : ''}>+ Key</button>
            </div>
          </div>
        </div>

        <div class="keys-scroll">
          ${ui.loadingKeys ? '<div class="muted" style="padding:8px">Scanning keys...</div>' : ''}
          ${
            filtered.length === 0 && !ui.loadingKeys
              ? '<div class="muted" style="padding:12px">No keys matched this pattern.</div>'
              : ui.viewMode === 'tree'
                ? renderKeyTreeNode(tree)
                : filtered
                    .map(
                      (entry) => `
                  <div class="key-row ${ui.activeKey === entry.key ? 'selected' : ''}" data-key="${escapeHtml(entry.key)}">
                    <div class="key-row-left">
                      <input type="checkbox" class="key-check" data-check-key="${escapeHtml(entry.key)}" ${ui.selectedKeys.has(entry.key) ? 'checked' : ''} />
                      <span class="badge type-${escapeHtml(entry.type)}">${escapeHtml(entry.type)}</span>
                      <span class="key-name">${escapeHtml(entry.key)}</span>
                    </div>
                    <span class="muted" style="font-size:11px">${escapeHtml(entry.ttl >= 0 ? formatTtl(entry.ttl) : '∞')}</span>
                  </div>
                `
                    )
                    .join('')
          }
        </div>

        <div class="sidebar-footer">
          <span class="muted" style="font-size:11.5px">
            Loaded ${filtered.length}${ui.totalEstimate !== undefined ? ` / ~${ui.totalEstimate}` : ''}
          </span>
          <div class="row-gap">
            <button class="btn btn-sm" id="btn-export-keys" title="Export scanned keys as JSON">Export</button>
            ${
              ui.cursor && ui.cursor !== '0'
                ? '<button class="btn btn-sm" id="btn-load-more">Load More</button>'
                : '<span class="muted" style="font-size:11px">End</span>'
            }
          </div>
        </div>
      </div>

      ${renderInspector()}
    </div>
  `;
}

function renderMonitorTab() {
  const s = ui.stats || {};
  const memPct =
    s.usedMemoryBytes && s.maxMemoryBytes
      ? Math.min(100, Math.round((s.usedMemoryBytes / s.maxMemoryBytes) * 100))
      : null;
  const insights = analyzeKeyspace(ui.keys);
  const cmdStats = Array.isArray(s.commandStats) ? s.commandStats : [];

  return `
    <div class="scroll-view">
      <div class="row-gap wrap" style="justify-content:space-between">
        <div>
          <h3 style="margin:0">Live Cache Telemetry & Operations</h3>
          <span class="muted">${escapeHtml(s.providerName || 'Disconnected')}${s.version ? ` · v${escapeHtml(s.version)}` : ''}</span>
        </div>
        <div class="row-gap">
          <span class="field-label">Auto-refresh:</span>
          <select id="monitor-interval" class="input" style="width:105px">
            <option value="0" ${ui.monitorIntervalMs === 0 ? 'selected' : ''}>Off</option>
            <option value="3000" ${ui.monitorIntervalMs === 3000 ? 'selected' : ''}>Every 3s</option>
            <option value="5000" ${ui.monitorIntervalMs === 5000 ? 'selected' : ''}>Every 5s</option>
            <option value="10000" ${ui.monitorIntervalMs === 10000 ? 'selected' : ''}>Every 10s</option>
          </select>
          <button class="btn btn-secondary" id="btn-refresh-monitor">Refresh Now</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <span class="label">Hit Rate</span>
          <span class="val">${s.hitRatePercent !== undefined ? `${s.hitRatePercent}%` : '—'}</span>
          <span class="muted" style="font-size:11px">Hits: ${s.hits ?? '—'} / Misses: ${s.misses ?? '—'}</span>
        </div>
        <div class="kpi-card">
          <span class="label">Throughput</span>
          <span class="val">${s.opsPerSec !== undefined ? `${s.opsPerSec} ops/s` : '—'}</span>
          <span class="muted" style="font-size:11px">Clients: ${s.connectedClients ?? '—'}</span>
        </div>
        <div class="kpi-card">
          <span class="label">Memory Usage</span>
          <span class="val">${formatBytes(s.usedMemoryBytes)}</span>
          <span class="muted" style="font-size:11px">${s.maxMemoryBytes ? `of ${formatBytes(s.maxMemoryBytes)} (${memPct}%)` : 'No maxmemory cap'}</span>
          ${memPct !== null ? `<div class="progress-bar"><div class="progress-fill" style="width:${memPct}%"></div></div>` : ''}
        </div>
        <div class="kpi-card">
          <span class="label">Keyspace</span>
          <span class="val">${s.totalKeys ?? '—'} keys</span>
          <span class="muted" style="font-size:11px">Evicted: ${s.evictedKeys ?? 0} · Expired: ${s.expiredKeys ?? 0}</span>
        </div>
      </div>

      <div class="panel-card">
        <div class="row-gap wrap" style="justify-content:space-between">
          <strong>Keyspace Insights (from ${insights.sampleCount} scanned keys)</strong>
          <span class="muted" style="font-size:11.5px">
            Sample Size: <strong>${formatBytes(insights.totalBytes)}</strong> ·
            No TTL: <strong>${insights.noExpiryCount}</strong> ·
            Expiring &le;5m: <strong>${insights.expiringSoonCount}</strong>
          </span>
        </div>
        ${
          insights.sampleCount === 0
            ? '<div class="muted">Scan keys in Explorer to generate prefix and TTL hygiene insights.</div>'
            : `
          <div class="form-grid">
            <div>
              <div class="field-label" style="margin-bottom:6px">Top Prefixes (click to filter Explorer)</div>
              <table class="data-table">
                <thead><tr><th>Prefix</th><th>Keys</th><th>No TTL</th><th>Bytes</th></tr></thead>
                <tbody>
                  ${insights.topPrefixes
                    .map(
                      (p) => `
                    <tr data-filter-prefix="${escapeHtml(p.prefix)}" style="cursor:pointer">
                      <td class="mono">${escapeHtml(p.prefix)}</td>
                      <td>${p.count}</td>
                      <td>${p.noExpiryCount}</td>
                      <td>${formatBytes(p.bytes)}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:6px">Largest Scanned Keys (click to inspect)</div>
              <table class="data-table">
                <thead><tr><th>Key</th><th>Type</th><th>Size</th></tr></thead>
                <tbody>
                  ${insights.largestKeys
                    .map(
                      (k) => `
                    <tr data-jump-key="${escapeHtml(k.key)}" style="cursor:pointer">
                      <td class="mono">${escapeHtml(k.key)}</td>
                      <td><span class="badge type-${escapeHtml(k.type)}">${escapeHtml(k.type)}</span></td>
                      <td>${formatBytes(k.sizeBytes)}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>
        `
        }
      </div>

      ${
        cmdStats.length > 0
          ? `
        <div class="panel-card">
          <strong>Command Breakdown (INFO commandstats)</strong>
          <table class="data-table">
            <thead><tr><th>Command</th><th>Calls</th><th>Total Time</th><th>Avg / Call</th></tr></thead>
            <tbody>
              ${cmdStats
                .map(
                  (c) => `
                <tr>
                  <td class="mono"><strong>${escapeHtml(c.command)}</strong></td>
                  <td>${c.calls.toLocaleString()}</td>
                  <td>${(c.usec / 1000).toFixed(2)} ms</td>
                  <td>${c.usecPerCall.toFixed(2)} µs</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
          : ''
      }

      <div class="panel-card">
        <div class="row-gap" style="justify-content:space-between">
          <strong>Recent Operations Stream</strong>
          <span class="muted" style="font-size:11px">Commands observed through CacheWala / Bridge</span>
        </div>
        ${
          ui.events.length === 0
            ? '<div class="muted">No operations recorded yet. Scan or inspect keys to capture telemetry.</div>'
            : `
          <table class="data-table">
            <thead><tr><th>Time</th><th>Command</th><th>Source</th><th>Duration</th><th>Status</th></tr></thead>
            <tbody>
              ${ui.events
                .slice(0, 30)
                .map(
                  (e) => `
                <tr>
                  <td class="muted">${new Date(e.timestamp).toLocaleTimeString()}</td>
                  <td class="mono">${escapeHtml(e.command)}</td>
                  <td>${escapeHtml(e.source || '')}</td>
                  <td>${e.durationMs} ms</td>
                  <td><span class="badge">${escapeHtml(e.status)}</span></td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        `
        }
      </div>

      <div class="panel-card">
        <strong>Slowlog Entries</strong>
        ${
          ui.slowlog.length === 0
            ? '<div class="muted">No slowlog entries reported for this provider.</div>'
            : `
          <table class="data-table">
            <thead><tr><th>ID</th><th>Time</th><th>Duration</th><th>Command</th></tr></thead>
            <tbody>
              ${ui.slowlog
                .map(
                  (row) => `
                <tr>
                  <td>#${row.id}</td>
                  <td class="muted">${new Date(row.timestamp).toLocaleTimeString()}</td>
                  <td>${(row.durationUs / 1000).toFixed(2)} ms</td>
                  <td class="mono">${escapeHtml(row.command)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        `
        }
      </div>
    </div>
  `;
}

function renderCliTab() {
  const conn = getActiveConnection();
  return `
    <div class="scroll-view">
      <div class="row-gap wrap" style="justify-content:space-between">
        <div>
          <h3 style="margin:0">Interactive Command Console</h3>
          <span class="muted">Target: ${escapeHtml(conn?.name || '')}${conn?.readOnly ? ' · 🔒 Read-Only Safe Mode (writes blocked)' : ''}</span>
        </div>
        <div class="row-gap wrap">
          <button class="btn btn-sm" data-quick-cmd="PING">PING</button>
          <button class="btn btn-sm" data-quick-cmd="DBSIZE">DBSIZE</button>
          <button class="btn btn-sm" data-quick-cmd="INFO">INFO</button>
          <button class="btn btn-sm" data-quick-cmd="SCAN 0 COUNT 20">SCAN</button>
          <button class="btn btn-sm" id="btn-cli-clear">Clear</button>
        </div>
      </div>

      <pre id="cli-output" class="cli-output">${escapeHtml(ui.cliLines.join('\n'))}</pre>

      <form id="cli-form" class="row-gap">
        <input id="cli-input" class="input mono" placeholder='Enter command e.g. SET app:env "staging" EX 300' autocomplete="off" />
        <button type="submit" class="btn btn-primary">Run</button>
      </form>
    </div>
  `;
}

function renderSetupTab() {
  const conn = getActiveConnection();
  const tunnel = conn ? buildTunnelHint(conn) : null;
  return `
    <div class="scroll-view">
      <div class="panel-card">
        <h3 style="margin:0">Local Bridge Configuration (Redis, AWS ElastiCache, Valkey, Dragonfly, Memcached)</h3>
        <p class="muted" style="margin:0">
          Browsers cannot open raw TCP sockets directly. Run CacheWala's zero-dependency local bridge to connect Chrome securely to any TCP/TLS cache:
        </p>
        <div class="row-gap">
          <code class="input mono">npx @cachewala/bridge</code>
          <button class="btn btn-secondary" id="btn-copy-bridge-cmd">Copy Command</button>
        </div>
        <div class="form-grid">
          <div>
            <label class="field-label">Default Bridge URL</label>
            <input id="bridge-default-url" class="input mono" value="${escapeHtml(state.bridgeDefaults?.url || 'http://127.0.0.1:4777')}" />
          </div>
          <div>
            <label class="field-label">Default Bridge Auth Token</label>
            <input id="bridge-default-token" type="password" class="input mono" value="${escapeHtml(state.bridgeDefaults?.token || '')}" placeholder="Paste token printed by bridge CLI" />
          </div>
        </div>
        <div class="row-gap">
          <button class="btn btn-primary" id="btn-save-bridge-defaults">Save Bridge Defaults</button>
          <button class="btn btn-secondary" id="btn-test-bridge-health">Test Bridge /health</button>
          <span id="bridge-health-msg" class="muted"></span>
        </div>
      </div>

      <div class="panel-card">
        <h3 style="margin:0">Cloud VPC Tunnel Helper (AWS ElastiCache & GCP Memorystore)</h3>
        <p class="muted" style="margin:0">
          For private VPC clusters, open a local port-forward tunnel and point your CacheWala connection host to <code>127.0.0.1</code>:
        </p>
        <pre class="code-preview">${escapeHtml(
          tunnel ||
            'ssh -N -L 6379:your-elasticache.cache.amazonaws.com:6379 ec2-user@bastion-host\n# or AWS SSM:\naws ssm start-session --target <BASTION_INSTANCE_ID> --document-name AWS-StartPortForwardingSessionToRemoteHost --parameters host="<ELASTICACHE_ENDPOINT>",portNumber="6379",localPortNumber="6379"'
        )}</pre>
      </div>

      <div class="panel-card">
        <h3 style="margin:0">Supported Cache Providers (${PROVIDER_CATALOG.length})</h3>
        <table class="data-table">
          <thead><tr><th>Provider</th><th>Category</th><th>Transport</th><th>Notes</th></tr></thead>
          <tbody>
            ${PROVIDER_CATALOG.map(
              (p) => `
              <tr>
                <td><strong>${escapeHtml(p.name)}</strong></td>
                <td>${escapeHtml(p.category)}</td>
                <td class="mono">${p.requiresBridge ? 'Local Bridge (TCP/TLS)' : 'Direct Browser'}</td>
                <td class="muted">${escapeHtml(p.description)}</td>
              </tr>
            `
            ).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderModal() {
  if (!ui.modal) return '';

  if (ui.modal.type === 'confirmDestructive') {
    return `
      <div class="modal-backdrop">
        <div class="modal">
          <h3 style="margin:0; color:#fca5a5">Confirm Destructive Command</h3>
          <p class="muted" style="margin:0">You are about to run a destructive command:</p>
          <pre class="code-preview">${escapeHtml(ui.modal.command)}</pre>
          <div class="row-gap" style="justify-content:flex-end">
            <button class="btn" id="modal-cancel">Cancel</button>
            <button class="btn btn-danger" id="modal-confirm-destructive">Execute Anyway</button>
          </div>
        </div>
      </div>
    `;
  }

  if (ui.modal.type === 'newKey') {
    return `
      <div class="modal-backdrop">
        <form id="new-key-form" class="modal">
          <h3 style="margin:0">Create New Cache Key</h3>
          <div>
            <label class="field-label">Key Name</label>
            <input name="key" class="input mono" required placeholder="e.g. user:1005:profile" />
          </div>
          <div class="form-grid">
            <div>
              <label class="field-label">Type</label>
              <select name="type" class="input">
                <option value="string">string</option>
                <option value="hash">hash (JSON object)</option>
                <option value="list">list (JSON array)</option>
                <option value="set">set (JSON array)</option>
                <option value="zset">zset ([{"member","score"}])</option>
              </select>
            </div>
            <div>
              <label class="field-label">TTL (seconds, empty = ∞)</label>
              <input name="ttl" type="number" class="input mono" placeholder="e.g. 3600" />
            </div>
          </div>
          <div>
            <label class="field-label">Value</label>
            <textarea name="value" class="input mono" rows="5" required placeholder='{"hello":"cachewala"}'></textarea>
          </div>
          <div class="row-gap" style="justify-content:flex-end">
            <button type="button" class="btn" id="modal-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Create Key</button>
          </div>
        </form>
      </div>
    `;
  }

  if (ui.modal.type === 'bulkTtl') {
    return `
      <div class="modal-backdrop">
        <form id="bulk-ttl-form" class="modal">
          <h3 style="margin:0">Update TTL for ${ui.selectedKeys.size} Selected Key(s)</h3>
          <div>
            <label class="field-label">TTL in seconds (-1 to remove expiry)</label>
            <input name="ttl" type="number" class="input mono" required value="3600" />
          </div>
          <div class="row-gap" style="justify-content:flex-end">
            <button type="button" class="btn" id="modal-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Apply TTL</button>
          </div>
        </form>
      </div>
    `;
  }

  if (ui.modal.type === 'cloneKey' && ui.activeDetail) {
    return `
      <div class="modal-backdrop">
        <form id="clone-key-form" class="modal">
          <h3 style="margin:0">Clone Key</h3>
          <div class="muted">Source: <code class="mono">${escapeHtml(ui.activeDetail.key)}</code></div>
          <div>
            <label class="field-label">New Key Name</label>
            <input name="targetKey" class="input mono" required value="${escapeHtml(ui.activeDetail.key)}:copy" />
          </div>
          <div class="row-gap" style="justify-content:flex-end">
            <button type="button" class="btn" id="modal-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Clone Key</button>
          </div>
        </form>
      </div>
    `;
  }

  if (ui.modal.type === 'connection') {
    const existing = ui.modal.editId
      ? state.connections.find((c) => c.id === ui.modal.editId)
      : null;
    const selectedProvider = ui.modal.provider || existing?.provider || 'redis';
    const spec = getProviderSpec(selectedProvider);
    const isRestUpstash = spec?.transport === 'rest-upstash';
    const isCfKv = spec?.transport === 'rest-cloudflare';
    const isBridged = spec?.requiresBridge;

    return `
      <div class="modal-backdrop">
        <form id="conn-form" class="modal">
          <h3 style="margin:0">${existing ? 'Edit Connection' : 'Add Cache Provider Connection'}</h3>
          ${
            !existing
              ? `<div class="row-gap wrap">
                  <span class="field-label">Presets:</span>
                  <button type="button" class="btn btn-sm" data-preset-provider="redis">Redis :6379</button>
                  <button type="button" class="btn btn-sm" data-preset-provider="elasticache">AWS ElastiCache</button>
                  <button type="button" class="btn btn-sm" data-preset-provider="upstash">Upstash REST</button>
                  <button type="button" class="btn btn-sm" data-preset-provider="memcached">Memcached</button>
                  <button type="button" class="btn btn-sm" data-preset-provider="cloudflare-kv">Cloudflare KV</button>
                </div>`
              : ''
          }
          <div class="form-grid">
            <div>
              <label class="field-label">Provider</label>
              <select id="conn-provider" name="provider" class="input">
                ${PROVIDER_CATALOG.map(
                  (p) =>
                    `<option value="${escapeHtml(p.id)}" ${p.id === selectedProvider ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
                ).join('')}
              </select>
            </div>
            <div>
              <label class="field-label">Environment</label>
              <select name="environment" class="input">
                ${['local', 'dev', 'staging', 'production']
                  .map(
                    (env) =>
                      `<option value="${env}" ${(existing?.environment || 'local') === env ? 'selected' : ''}>${env}</option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>

          <div>
            <label class="field-label">Display Name</label>
            <input name="name" class="input" required value="${escapeHtml(existing?.name || spec?.shortName || '')}" placeholder="e.g. Prod AWS ElastiCache" />
          </div>

          ${
            isBridged
              ? `
            <div class="form-grid">
              <div>
                <label class="field-label">Host / Endpoint</label>
                <input name="host" class="input mono" value="${escapeHtml(existing?.host || '127.0.0.1')}" />
              </div>
              <div>
                <label class="field-label">Port</label>
                <input name="port" type="number" class="input mono" value="${escapeHtml(existing?.port || spec?.defaultPort || 6379)}" />
              </div>
            </div>
            <div class="form-grid">
              <div>
                <label class="field-label">Username (ACL optional)</label>
                <input name="username" class="input mono" value="${escapeHtml(existing?.username || '')}" />
              </div>
              <div>
                <label class="field-label">Password / Auth Token</label>
                <input name="password" type="password" class="input mono" value="${escapeHtml(existing?.password || '')}" />
              </div>
            </div>
            <div class="form-grid">
              <div>
                <label class="field-label">DB Index</label>
                <input name="db" type="number" class="input mono" value="${escapeHtml(existing?.db ?? 0)}" />
              </div>
              <div style="display:flex; align-items:flex-end; gap:12px; padding-bottom:6px">
                <label><input type="checkbox" name="tls" ${(existing?.tls ?? spec?.defaultTls) ? 'checked' : ''} /> Use TLS</label>
                <label><input type="checkbox" name="readOnly" ${existing?.readOnly ? 'checked' : ''} /> Read-Only Safe Mode</label>
              </div>
            </div>
          `
              : ''
          }

          ${
            isRestUpstash
              ? `
            <div>
              <label class="field-label">Upstash / Vercel KV REST URL</label>
              <input name="restUrl" class="input mono" required value="${escapeHtml(existing?.restUrl || '')}" placeholder="https://us1-example.upstash.io" />
            </div>
            <div>
              <label class="field-label">REST Token</label>
              <input name="restToken" type="password" class="input mono" required value="${escapeHtml(existing?.restToken || '')}" />
            </div>
            <label><input type="checkbox" name="readOnly" ${existing?.readOnly ? 'checked' : ''} /> Read-Only Safe Mode</label>
          `
              : ''
          }

          ${
            isCfKv
              ? `
            <div class="form-grid">
              <div>
                <label class="field-label">Account ID</label>
                <input name="accountId" class="input mono" required value="${escapeHtml(existing?.accountId || '')}" />
              </div>
              <div>
                <label class="field-label">Namespace ID</label>
                <input name="namespaceId" class="input mono" required value="${escapeHtml(existing?.namespaceId || '')}" />
              </div>
            </div>
            <div>
              <label class="field-label">Cloudflare API Token</label>
              <input name="apiToken" type="password" class="input mono" required value="${escapeHtml(existing?.apiToken || '')}" />
            </div>
            <label><input type="checkbox" name="readOnly" ${existing?.readOnly ? 'checked' : ''} /> Read-Only Safe Mode</label>
          `
              : ''
          }

          <div class="row-gap wrap" style="justify-content:space-between; margin-top:4px">
            <div class="row-gap">
              ${existing ? `<button type="button" class="btn btn-danger" id="btn-delete-conn">Delete</button>` : ''}
              <button type="button" class="btn btn-secondary" id="btn-test-conn">Test Connection</button>
              <span class="muted" style="font-size:11.5px" id="test-conn-result">${escapeHtml(ui.testConnStatus)}</span>
            </div>
            <div class="row-gap">
              <button type="button" class="btn" id="modal-cancel">Cancel</button>
              <button type="submit" class="btn btn-primary">${existing ? 'Save Connection' : 'Add Connection'}</button>
            </div>
          </div>
        </form>
      </div>
    `;
  }

  return '';
}

function render() {
  const conn = getActiveConnection();
  const spec = getProviderSpec(conn?.provider);

  root.innerHTML = `
    <div class="app-shell ${isSidePanel ? 'sidepanel-mode' : ''}">
      <header class="topbar">
        <div class="topbar-left">
          <div class="brand">
            <span class="brand-mark">⚡</span>
            <div>
              <div class="brand-title">CacheWala</div>
            </div>
          </div>
          <div class="nav-tabs">
            <button class="nav-tab ${ui.tab === 'explorer' ? 'active' : ''}" data-tab="explorer">Explorer</button>
            <button class="nav-tab ${ui.tab === 'monitor' ? 'active' : ''}" data-tab="monitor">Monitor</button>
            <button class="nav-tab ${ui.tab === 'cli' ? 'active' : ''}" data-tab="cli">Console</button>
            <button class="nav-tab ${ui.tab === 'setup' ? 'active' : ''}" data-tab="setup">Bridge & Providers</button>
          </div>
        </div>

        <div class="topbar-right">
          ${
            ui.statusError
              ? `<span class="status-pill err" title="${escapeHtml(ui.statusError)}">⚠ ${escapeHtml(ui.statusError)}</span>`
              : `<span class="status-pill ok">${escapeHtml(spec?.shortName || '')}${ui.pingLatencyMs !== null ? ` · ${ui.pingLatencyMs} ms` : ''}</span>`
          }
          <button class="btn btn-sm" id="btn-toggle-ro" title="Toggle Read-Only Safe Mode">
            ${conn?.readOnly ? '🔒 Read-Only' : '🔓 Writable'}
          </button>
          <button class="btn btn-sm" id="btn-refresh-all">Refresh</button>
          <button class="btn btn-sm" id="btn-toggle-theme">${state.theme === 'dark' ? '☀' : '🌙'}</button>
        </div>
      </header>

      <aside class="sidebar">
        <div class="sidebar-header">
          <strong>Connections</strong>
          <button class="btn btn-sm btn-primary" id="btn-add-conn">+ New</button>
        </div>
        <div class="conn-list">
          ${state.connections
            .map((c) => {
              const pSpec = getProviderSpec(c.provider);
              return `
                <div class="conn-card ${c.id === conn?.id ? 'active' : ''}" data-conn-id="${escapeHtml(c.id)}">
                  <div class="conn-card-top">
                    <span class="conn-name">${escapeHtml(c.name)}</span>
                    <button class="btn btn-sm btn-ghost" data-edit-conn="${escapeHtml(c.id)}" title="Edit connection">⚙</button>
                  </div>
                  <div class="conn-meta">
                    <span>${escapeHtml(pSpec?.shortName || c.provider)} · ${escapeHtml(c.environment || 'local')}</span>
                    <span>${c.readOnly ? '🔒' : ''}</span>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
        <div class="sidebar-footer">
          <button class="btn btn-sm" id="btn-export-profiles">Export JSON</button>
          <label class="btn btn-sm" style="cursor:pointer">
            Import
            <input id="input-import-profiles" type="file" accept=".json" style="display:none" />
          </label>
        </div>
      </aside>

      <main class="main-area">
        ${
          ui.tab === 'explorer'
            ? renderExplorerTab()
            : ui.tab === 'monitor'
              ? renderMonitorTab()
              : ui.tab === 'cli'
                ? renderCliTab()
                : renderSetupTab()
        }
      </main>
    </div>
    ${renderModal()}
    ${ui.toast ? `<div class="toast">${escapeHtml(ui.toast)}</div>` : ''}
  `;

  bindEvents();
}

function bindEvents() {
  document.querySelectorAll('[data-tab]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      ui.tab = btn.dataset.tab;
      render();
      if (ui.tab === 'monitor') await refreshMonitor();
    })
  );

  document.querySelectorAll('[data-conn-id]').forEach((card) =>
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-edit-conn]')) return;
      selectConnection(card.dataset.connId);
    })
  );

  document.querySelectorAll('[data-edit-conn]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      ui.modal = { type: 'connection', editId: btn.dataset.editConn };
      render();
    })
  );

  document.getElementById('btn-add-conn')?.addEventListener('click', () => {
    ui.modal = { type: 'connection' };
    render();
  });

  document.getElementById('btn-refresh-all')?.addEventListener('click', refreshAll);

  document.getElementById('btn-toggle-theme')?.addEventListener('click', async () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = state.theme;
    await saveState(state);
    render();
  });

  document.getElementById('btn-toggle-ro')?.addEventListener('click', async () => {
    const conn = getActiveConnection();
    if (!conn) return;
    conn.readOnly = !conn.readOnly;
    adapterCache.clear();
    await saveState(state);
    showToast(conn.readOnly ? 'Read-Only Safe Mode enabled' : 'Write access enabled');
    render();
  });

  document.getElementById('btn-export-profiles')?.addEventListener('click', () => {
    const payload = JSON.stringify(stripSecretsForExport(state.connections), null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cachewala-connections.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported connection profiles (secrets stripped)');
  });

  document.getElementById('input-import-profiles')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imported = JSON.parse(await file.text());
      if (!Array.isArray(imported)) throw new Error('Expected JSON array');
      for (const item of imported) {
        if (!item.provider || !item.name) continue;
        state.connections.push({ ...item, id: crypto.randomUUID() });
      }
      await saveState(state);
      showToast(`Imported ${imported.length} profile(s)`);
      render();
    } catch (err) {
      showToast(`Import failed: ${err.message}`);
    }
  });

  // Explorer events
  document.getElementById('scan-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    ui.pattern = document.getElementById('pattern-input').value.trim() || '*';
    scanKeys(true);
  });

  document.getElementById('type-filter')?.addEventListener('change', (e) => {
    ui.typeFilter = e.target.value;
    render();
  });

  document.getElementById('btn-toggle-view')?.addEventListener('click', () => {
    ui.viewMode = ui.viewMode === 'tree' ? 'flat' : 'tree';
    render();
  });

  document.getElementById('db-select')?.addEventListener('change', (e) => {
    switchDatabase(e.target.value);
  });

  document.getElementById('btn-load-more')?.addEventListener('click', () => scanKeys(false));
  document.getElementById('btn-export-keys')?.addEventListener('click', exportKeysJson);
  document.getElementById('btn-bulk-delete')?.addEventListener('click', bulkDeleteSelected);
  document.getElementById('btn-bulk-ttl')?.addEventListener('click', () => {
    ui.modal = { type: 'bulkTtl' };
    render();
  });

  document.querySelectorAll('[data-folder]').forEach((hdr) =>
    hdr.addEventListener('click', () => {
      const p = hdr.dataset.folder;
      if (ui.collapsedFolders.has(p)) ui.collapsedFolders.delete(p);
      else ui.collapsedFolders.add(p);
      render();
    })
  );

  document.querySelectorAll('[data-check-key]').forEach((chk) =>
    chk.addEventListener('click', (e) => {
      e.stopPropagation();
      const k = chk.dataset.checkKey;
      if (chk.checked) ui.selectedKeys.add(k);
      else ui.selectedKeys.delete(k);
      render();
    })
  );

  document.querySelectorAll('[data-key]').forEach((row) =>
    row.addEventListener('click', (e) => {
      if (e.target.closest('.key-check')) return;
      openKeyDetail(row.dataset.key);
    })
  );

  const openNewKeyModal = () => {
    ui.modal = { type: 'newKey' };
    render();
  };
  document.getElementById('btn-new-key')?.addEventListener('click', openNewKeyModal);
  document.getElementById('btn-new-key-empty')?.addEventListener('click', openNewKeyModal);
  document.getElementById('btn-refresh-empty')?.addEventListener('click', () => scanKeys(true));

  // Inspector events
  document.getElementById('value-editor')?.addEventListener('input', (e) => {
    ui.editDraft = e.target.value;
  });
  document.getElementById('ttl-input')?.addEventListener('input', (e) => {
    ui.ttlDraft = e.target.value;
  });
  document.getElementById('btn-watch-key')?.addEventListener('click', toggleKeyWatch);
  document.getElementById('btn-clone-key')?.addEventListener('click', () => {
    if (!ui.activeDetail) return;
    ui.modal = { type: 'cloneKey' };
    render();
  });
  document.getElementById('btn-save-key')?.addEventListener('click', saveActiveKey);
  document.getElementById('btn-delete-key')?.addEventListener('click', () => {
    if (ui.activeDetail) deleteKey(ui.activeDetail.key);
  });
  document.querySelectorAll('[data-ttl-preset]').forEach((btn) =>
    btn.addEventListener('click', () => applyTtl(Number(btn.dataset.ttlPreset)))
  );
  document.getElementById('btn-copy-key')?.addEventListener('click', async () => {
    await navigator.clipboard.writeText(ui.activeDetail.key);
    showToast('Key copied to clipboard');
  });
  document.getElementById('btn-copy-cli')?.addEventListener('click', async () => {
    const cmd = formatCliCommand(['GET', ui.activeDetail.key]);
    await navigator.clipboard.writeText(cmd);
    showToast(`Copied: ${cmd}`);
  });
  document.getElementById('btn-prettify-json')?.addEventListener('click', () => {
    const res = tryFormatJson(ui.editDraft);
    if (res.isJson) {
      ui.editDraft = res.formatted;
      render();
    } else {
      showToast('Content is not valid JSON');
    }
  });

  // Monitor events
  document.getElementById('btn-refresh-monitor')?.addEventListener('click', refreshMonitor);
  document.getElementById('monitor-interval')?.addEventListener('change', (e) => {
    setMonitorInterval(Number(e.target.value));
  });
  document.querySelectorAll('[data-filter-prefix]').forEach((row) =>
    row.addEventListener('click', async () => {
      const prefix = row.dataset.filterPrefix;
      ui.pattern = prefix === '(root)' ? '*' : `${prefix}:*`;
      ui.tab = 'explorer';
      await scanKeys(true);
    })
  );
  document.querySelectorAll('[data-jump-key]').forEach((row) =>
    row.addEventListener('click', async () => {
      const key = row.dataset.jumpKey;
      ui.tab = 'explorer';
      await openKeyDetail(key);
    })
  );

  // CLI events
  document.getElementById('cli-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('cli-input');
    const val = input.value;
    input.value = '';
    runCliCommand(val);
  });
  document.getElementById('cli-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' && ui.cliHistory.length > 0) {
      e.preventDefault();
      ui.cliHistoryIndex = Math.min(ui.cliHistoryIndex + 1, ui.cliHistory.length - 1);
      e.target.value = ui.cliHistory[ui.cliHistoryIndex];
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      ui.cliHistoryIndex = Math.max(ui.cliHistoryIndex - 1, -1);
      e.target.value = ui.cliHistoryIndex === -1 ? '' : ui.cliHistory[ui.cliHistoryIndex];
    }
  });
  document.querySelectorAll('[data-quick-cmd]').forEach((btn) =>
    btn.addEventListener('click', () => runCliCommand(btn.dataset.quickCmd))
  );
  document.getElementById('btn-cli-clear')?.addEventListener('click', () => {
    ui.cliLines = [];
    render();
  });

  // Setup events
  document.getElementById('btn-copy-bridge-cmd')?.addEventListener('click', async () => {
    await navigator.clipboard.writeText('npx @cachewala/bridge');
    showToast('Copied bridge command');
  });
  document.getElementById('btn-save-bridge-defaults')?.addEventListener('click', async () => {
    state.bridgeDefaults = {
      url: document.getElementById('bridge-default-url').value.trim() || 'http://127.0.0.1:4777',
      token: document.getElementById('bridge-default-token').value.trim()
    };
    adapterCache.clear();
    await saveState(state);
    showToast('Saved default Bridge settings');
  });
  document.getElementById('btn-test-bridge-health')?.addEventListener('click', async () => {
    const out = document.getElementById('bridge-health-msg');
    const url = (document.getElementById('bridge-default-url').value || '').replace(/\/+$/, '');
    try {
      const res = await fetch(`${url}/health`);
      const json = await res.json();
      out.textContent = json.ok ? `✓ Bridge v${json.version} reachable` : 'Unexpected response';
    } catch (err) {
      out.textContent = `✗ Offline (${err.message})`;
    }
  });

  // Modal events
  document.getElementById('modal-cancel')?.addEventListener('click', () => {
    ui.modal = null;
    render();
  });

  document.getElementById('modal-confirm-destructive')?.addEventListener('click', async () => {
    const cmd = ui.modal.command;
    ui.modal = null;
    await runCliCommand(cmd, true);
  });

  document.getElementById('conn-provider')?.addEventListener('change', (e) => {
    ui.testConnStatus = '';
    ui.modal = { ...ui.modal, provider: e.target.value };
    render();
  });

  document.querySelectorAll('[data-preset-provider]').forEach((btn) =>
    btn.addEventListener('click', () => {
      ui.testConnStatus = '';
      ui.modal = { ...ui.modal, provider: btn.dataset.presetProvider };
      render();
    })
  );

  document.getElementById('btn-test-conn')?.addEventListener('click', async () => {
    const form = document.getElementById('conn-form');
    if (!form) return;
    const statusEl = document.getElementById('test-conn-result');
    statusEl.textContent = 'Testing...';
    try {
      const draft = buildProfileFromForm(form, null);
      const adapter = createCacheAdapter({
        ...draft,
        bridgeUrl: state.bridgeDefaults?.url || 'http://127.0.0.1:4777',
        bridgeToken: state.bridgeDefaults?.token || ''
      });
      const res = await adapter.ping();
      ui.testConnStatus = `✓ ${res.reply} (${res.latencyMs} ms)`;
      statusEl.textContent = ui.testConnStatus;
    } catch (err) {
      ui.testConnStatus = `✗ ${err.message}`;
      statusEl.textContent = ui.testConnStatus;
    }
  });

  document.getElementById('btn-delete-conn')?.addEventListener('click', async () => {
    const id = ui.modal?.editId;
    if (!id || state.connections.length <= 1) {
      showToast('Keep at least one connection profile');
      return;
    }
    state.connections = state.connections.filter((c) => c.id !== id);
    if (state.activeConnectionId === id) {
      state.activeConnectionId = state.connections[0].id;
    }
    ui.modal = null;
    await saveState(state);
    await refreshAll();
  });

  document.getElementById('conn-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const existing = ui.modal?.editId
      ? state.connections.find((c) => c.id === ui.modal.editId)
      : null;
    const profile = buildProfileFromForm(e.target, existing);

    if (existing) {
      const idx = state.connections.findIndex((c) => c.id === existing.id);
      state.connections[idx] = profile;
    } else {
      state.connections.push(profile);
    }
    adapterCache.clear();
    ui.testConnStatus = '';
    ui.modal = null;
    await selectConnection(profile.id);
    showToast(existing ? 'Connection updated' : 'Connection added');
  });

  document.getElementById('bulk-ttl-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ttl = Number(new FormData(e.target).get('ttl'));
    ui.modal = null;
    await bulkApplyTtl(Number.isFinite(ttl) ? ttl : -1);
  });

  document.getElementById('clone-key-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const targetKey = String(new FormData(e.target).get('targetKey') || '').trim();
    if (!targetKey || !ui.activeDetail) return;
    try {
      await getAdapter().setKey({
        key: targetKey,
        type: ui.activeDetail.type,
        value: ui.activeDetail.value,
        ttl: ui.activeDetail.ttl
      });
      ui.modal = null;
      showToast(`Cloned to "${targetKey}"`);
      await scanKeys(true);
      await openKeyDetail(targetKey);
    } catch (err) {
      showToast(`Clone failed: ${err.message}`);
    }
  });

  document.getElementById('new-key-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const key = String(fd.get('key')).trim();
    const type = String(fd.get('type'));
    const rawVal = String(fd.get('value'));
    const rawTtl = String(fd.get('ttl') || '').trim();
    const ttl = rawTtl ? Number(rawTtl) : -1;

    try {
      const value = type === 'string' ? rawVal : JSON.parse(rawVal);
      await getAdapter().setKey({ key, type, value, ttl });
      ui.modal = null;
      showToast(`Created "${key}"`);
      await scanKeys(true);
      await openKeyDetail(key);
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  });
}

function buildProfileFromForm(formEl, existing) {
  const fd = new FormData(formEl);
  return {
    id: existing?.id || crypto.randomUUID(),
    name: String(fd.get('name') || '').trim(),
    provider: String(fd.get('provider')),
    environment: String(fd.get('environment') || 'local'),
    host: fd.get('host') ? String(fd.get('host')).trim() : undefined,
    port: fd.get('port') ? Number(fd.get('port')) : undefined,
    username: fd.get('username') ? String(fd.get('username')).trim() : undefined,
    password: fd.get('password') ? String(fd.get('password')) : undefined,
    db: fd.get('db') !== null ? Number(fd.get('db')) : 0,
    tls: fd.get('tls') === 'on',
    readOnly: fd.get('readOnly') === 'on',
    restUrl: fd.get('restUrl') ? String(fd.get('restUrl')).trim() : undefined,
    restToken: fd.get('restToken') ? String(fd.get('restToken')).trim() : undefined,
    accountId: fd.get('accountId') ? String(fd.get('accountId')).trim() : undefined,
    namespaceId: fd.get('namespaceId') ? String(fd.get('namespaceId')).trim() : undefined,
    apiToken: fd.get('apiToken') ? String(fd.get('apiToken')).trim() : undefined,
    createdAt: existing?.createdAt || new Date().toISOString()
  };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && ui.modal) {
    ui.modal = null;
    ui.testConnStatus = '';
    render();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && ui.tab === 'explorer' && ui.activeDetail) {
    e.preventDefault();
    saveActiveKey();
    return;
  }
  if (
    e.key === '/' &&
    ui.tab === 'explorer' &&
    !ui.modal &&
    !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '')
  ) {
    e.preventDefault();
    document.getElementById('pattern-input')?.focus();
  }
});

async function init() {
  state = await loadState();
  document.documentElement.dataset.theme = state.theme || 'dark';
  const params = new URLSearchParams(location.search);
  const initialTab = params.get('tab');
  if (initialTab && ['explorer', 'monitor', 'cli', 'setup'].includes(initialTab)) {
    ui.tab = initialTab;
  }
  await refreshAll();
  const initialKey = params.get('key');
  if (initialKey) {
    await openKeyDetail(initialKey);
  }
}

init();
