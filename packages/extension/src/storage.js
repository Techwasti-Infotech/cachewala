const STORAGE_KEY = 'cachewala.state.v1';

const DEFAULT_STATE = {
  theme: 'dark',
  activeConnectionId: 'demo-sandbox',
  bridgeDefaults: {
    url: 'http://127.0.0.1:4777',
    token: ''
  },
  connections: [
    {
      id: 'demo-sandbox',
      name: 'Sandbox Cache (Demo)',
      provider: 'demo',
      environment: 'local',
      readOnly: false,
      createdAt: '2026-12-07T00:00:00.000Z'
    },
    {
      id: 'active-tab-storage',
      name: 'Active Tab Web Storage',
      provider: 'browser-cache',
      environment: 'local',
      readOnly: false,
      createdAt: '2026-12-07T00:00:00.000Z'
    }
  ]
};

function hasChromeStorage() {
  return typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
}

export async function loadState() {
  let raw = null;
  if (hasChromeStorage()) {
    const res = await chrome.storage.local.get(STORAGE_KEY);
    raw = res[STORAGE_KEY] ?? null;
  } else {
    try {
      const txt = localStorage.getItem(STORAGE_KEY);
      raw = txt ? JSON.parse(txt) : null;
    } catch {
      raw = null;
    }
  }
  if (!raw || !Array.isArray(raw.connections) || raw.connections.length === 0) {
    const initial = structuredClone(DEFAULT_STATE);
    await saveState(initial);
    return initial;
  }
  return {
    ...DEFAULT_STATE,
    ...raw,
    bridgeDefaults: { ...DEFAULT_STATE.bridgeDefaults, ...(raw.bridgeDefaults || {}) }
  };
}

export async function saveState(state) {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [STORAGE_KEY]: state });
  } else {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }
}

export function stripSecretsForExport(connections) {
  return connections.map((c) => ({
    ...c,
    password: c.password ? '' : undefined,
    bridgeToken: c.bridgeToken ? '' : undefined,
    restToken: c.restToken ? '' : undefined,
    apiToken: c.apiToken ? '' : undefined
  }));
}
