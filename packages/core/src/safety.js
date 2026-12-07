const DESTRUCTIVE_COMMANDS = new Set([
  'FLUSHALL',
  'FLUSHDB',
  'FLUSH_ALL',
  'SHUTDOWN',
  'DEBUG',
  'SWAPDB',
  'MIGRATE',
  'RESTORE',
  'SLAVEOF',
  'REPLICAOF',
  'MODULE',
  'ACL'
]);

const WRITE_COMMANDS = new Set([
  ...DESTRUCTIVE_COMMANDS,
  'SET',
  'SETEX',
  'PSETEX',
  'SETNX',
  'MSET',
  'MSETNX',
  'APPEND',
  'INCR',
  'INCRBY',
  'INCRBYFLOAT',
  'DECR',
  'DECRBY',
  'DEL',
  'UNLINK',
  'EXPIRE',
  'PEXPIRE',
  'EXPIREAT',
  'PERSIST',
  'RENAME',
  'RENAMENX',
  'COPY',
  'HSET',
  'HSETNX',
  'HMSET',
  'HDEL',
  'HINCRBY',
  'LPUSH',
  'RPUSH',
  'LPOP',
  'RPOP',
  'LSET',
  'LREM',
  'LTRIM',
  'SADD',
  'SREM',
  'SPOP',
  'ZADD',
  'ZREM',
  'ZINCRBY',
  'XADD',
  'XDEL',
  'ADD',
  'REPLACE',
  'DELETE',
  'CAS',
  'TOUCH',
  'CONFIG'
]);

/**
 * Parse a CLI command string into tokens, respecting single/double quotes and backslash escapes.
 * @param {string} input
 * @returns {string[]}
 */
export function parseCommandLine(input) {
  const tokens = [];
  let current = '';
  let quote = null;
  let escaping = false;
  let hasToken = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (escaping) {
      current += ch;
      escaping = false;
      hasToken = true;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaping = true;
      hasToken = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }

  if (escaping) {
    current += '\\';
  }
  if (quote) {
    throw new Error(`Unterminated ${quote} quote in command`);
  }
  if (hasToken) {
    tokens.push(current);
  }
  return tokens;
}

/**
 * Check if a command is highly destructive (flush/shutdown/acl/etc.).
 * @param {string | string[]} commandOrTokens
 */
export function isDestructiveCommand(commandOrTokens) {
  const tokens = Array.isArray(commandOrTokens)
    ? commandOrTokens
    : parseCommandLine(commandOrTokens);
  if (tokens.length === 0) return false;
  const cmd = tokens[0].toUpperCase();
  if (cmd === 'CONFIG' && tokens[1]?.toUpperCase() === 'SET') return true;
  return DESTRUCTIVE_COMMANDS.has(cmd);
}

/**
 * Check if a command mutates cache state (blocked in Read-Only Safe Mode).
 * @param {string | string[]} commandOrTokens
 */
export function isWriteCommand(commandOrTokens) {
  const tokens = Array.isArray(commandOrTokens)
    ? commandOrTokens
    : parseCommandLine(commandOrTokens);
  if (tokens.length === 0) return false;
  const cmd = tokens[0].toUpperCase();
  if (cmd === 'CONFIG') {
    return tokens[1]?.toUpperCase() !== 'GET';
  }
  return WRITE_COMMANDS.has(cmd);
}
