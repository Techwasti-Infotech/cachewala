#!/usr/bin/env node
import { createBridgeServer } from './server.js';

function parseArgs(argv) {
  const opts = {
    host: '127.0.0.1',
    port: 4777,
    token: process.env.CACHEWALA_BRIDGE_TOKEN || undefined,
    requireAuth: true
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--port' || arg === '-p') {
      opts.port = Number(argv[i + 1] || 4777);
      i += 1;
    } else if (arg === '--host' || arg === '-H') {
      opts.host = argv[i + 1] || '127.0.0.1';
      i += 1;
    } else if (arg === '--token' || arg === '-t') {
      opts.token = argv[i + 1];
      i += 1;
    } else if (arg === '--no-auth') {
      opts.requireAuth = false;
    } else if (arg === '--help' || arg === '-h') {
      console.log(`
CacheWala Local Bridge (Apache-2.0)

Usage:
  cachewala-bridge [options]

Options:
  -p, --port <number>   Port to listen on (default: 4777)
  -H, --host <addr>     Bind address (default: 127.0.0.1)
  -t, --token <secret>  Static auth token (auto-generated if omitted)
      --no-auth         Disable bearer token check (local dev only)
  -h, --help            Show help
`);
      process.exit(0);
    }
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const bridge = createBridgeServer(opts);
const info = await bridge.start();

console.log('');
console.log('  ⚡ CacheWala Local Bridge is running');
console.log(`  ─────────────────────────────────────────────`);
console.log(`  Bridge URL : http://${info.host}:${info.port}`);
if (opts.requireAuth) {
  console.log(`  Auth Token : ${info.token}`);
} else {
  console.log('  Auth Token : (disabled via --no-auth)');
}
console.log('  Protocols  : RESP2/TLS (Redis, ElastiCache, Valkey, Dragonfly), Memcached');
console.log('  Press Ctrl+C to stop');
console.log('');
