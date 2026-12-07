/**
 * Format byte count into human-readable units.
 * @param {number | null | undefined} bytes
 */
export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return '—';
  if (bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[unitIdx]}`;
}

/**
 * Format TTL in seconds to a readable badge label.
 * @param {number | null | undefined} ttlSeconds
 */
export function formatTtl(ttlSeconds) {
  if (ttlSeconds === null || ttlSeconds === undefined) return 'N/A';
  if (ttlSeconds === -1) return 'No expiry (∞)';
  if (ttlSeconds === -2 || ttlSeconds < 0) return 'Expired / Missing';
  if (ttlSeconds < 60) return `${ttlSeconds}s`;
  const days = Math.floor(ttlSeconds / 86400);
  const hours = Math.floor((ttlSeconds % 86400) / 3600);
  const mins = Math.floor((ttlSeconds % 3600) / 60);
  const secs = ttlSeconds % 60;
  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0) parts.push(`${mins}m`);
  if (secs > 0 && days === 0) parts.push(`${secs}s`);
  return parts.join(' ');
}

/**
 * Attempt to parse and pretty-print a JSON string.
 * @param {string} raw
 * @returns {{ isJson: boolean, formatted: string, parsed?: unknown }}
 */
export function tryFormatJson(raw) {
  if (typeof raw !== 'string') {
    return { isJson: false, formatted: String(raw ?? '') };
  }
  const trimmed = raw.trim();
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) {
    return { isJson: false, formatted: raw };
  }
  try {
    const parsed = JSON.parse(trimmed);
    return {
      isJson: true,
      formatted: JSON.stringify(parsed, null, 2),
      parsed
    };
  } catch {
    return { isJson: false, formatted: raw };
  }
}

/**
 * Convert a glob-style cache key pattern (e.g. "user:*:session?") into a RegExp.
 * @param {string} pattern
 */
export function globToRegex(pattern) {
  if (!pattern || pattern === '*') return /^.*$/s;
  let regexStr = '^';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '*') {
      regexStr += '.*';
    } else if (ch === '?') {
      regexStr += '.';
    } else if ('\\^$.|+()[]{}'.includes(ch)) {
      regexStr += `\\${ch}`;
    } else {
      regexStr += ch;
    }
  }
  regexStr += '$';
  return new RegExp(regexStr, 's');
}

/**
 * Format an array of command tokens as a copy-pasteable CLI invocation.
 * @param {string[]} args
 */
export function formatCliCommand(args) {
  return args
    .map((arg) => {
      if (arg === '') return '""';
      if (/[\s"'\\]/.test(arg)) {
        return `"${arg.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
      }
      return arg;
    })
    .join(' ');
}

/**
 * Group flat cache keys by a namespace delimiter (default ":") into a tree structure.
 * @template {{ key: string }} T
 * @param {T[]} entries
 * @param {string} [delimiter]
 * @returns {{
 *   name: string,
 *   prefix: string,
 *   count: number,
 *   children: any[],
 *   items: T[]
 * }}
 */
export function buildKeyTree(entries, delimiter = ':') {
  const root = {
    name: 'root',
    prefix: '',
    count: 0,
    childrenMap: new Map(),
    items: /** @type {T[]} */ ([])
  };

  for (const entry of entries) {
    const parts = delimiter ? entry.key.split(delimiter) : [entry.key];
    root.count += 1;
    if (parts.length <= 1) {
      root.items.push(entry);
      continue;
    }

    let current = root;
    let runningPrefix = '';
    for (let i = 0; i < parts.length - 1; i += 1) {
      const segment = parts[i] || '(empty)';
      runningPrefix = runningPrefix ? `${runningPrefix}${delimiter}${segment}` : segment;
      let next = current.childrenMap.get(segment);
      if (!next) {
        next = {
          name: segment,
          prefix: runningPrefix,
          count: 0,
          childrenMap: new Map(),
          items: /** @type {T[]} */ ([])
        };
        current.childrenMap.set(segment, next);
      }
      next.count += 1;
      current = next;
    }
    current.items.push(entry);
  }

  /** @param {typeof root} node */
  const finalize = (node) => {
    const children = Array.from(node.childrenMap.values())
      .map(finalize)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    const items = [...node.items].sort((a, b) => a.key.localeCompare(b.key));
    return {
      name: node.name,
      prefix: node.prefix,
      count: node.count,
      children,
      items
    };
  };

  return finalize(root);
}
