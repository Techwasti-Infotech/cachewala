/**
 * Analyze scanned key entries for prefix distribution, type breakdown, TTL hygiene, and largest keys.
 * @param {Array<{ key: string, type: string, ttl: number, sizeBytes?: number | null }>} entries
 * @param {string} [delimiter]
 */
export function analyzeKeyspace(entries, delimiter = ':') {
  const byType = /** @type {Record<string, number>} */ ({});
  const prefixMap = new Map();
  let noExpiryCount = 0;
  let expiringSoonCount = 0;
  let totalBytes = 0;

  for (const entry of entries) {
    byType[entry.type] = (byType[entry.type] || 0) + 1;

    if (entry.ttl === -1) {
      noExpiryCount += 1;
    } else if (entry.ttl >= 0 && entry.ttl <= 300) {
      expiringSoonCount += 1;
    }

    const bytes = typeof entry.sizeBytes === 'number' && entry.sizeBytes > 0 ? entry.sizeBytes : 0;
    totalBytes += bytes;

    const sepIdx = delimiter ? entry.key.indexOf(delimiter) : -1;
    const prefix = sepIdx > 0 ? entry.key.slice(0, sepIdx) : '(root)';
    const current = prefixMap.get(prefix) || {
      prefix,
      count: 0,
      bytes: 0,
      noExpiryCount: 0
    };
    current.count += 1;
    current.bytes += bytes;
    if (entry.ttl === -1) current.noExpiryCount += 1;
    prefixMap.set(prefix, current);
  }

  const topPrefixes = Array.from(prefixMap.values())
    .sort((a, b) => b.bytes - a.bytes || b.count - a.count || a.prefix.localeCompare(b.prefix))
    .slice(0, 12);

  const largestKeys = [...entries]
    .filter((e) => typeof e.sizeBytes === 'number' && e.sizeBytes > 0)
    .sort((a, b) => (b.sizeBytes || 0) - (a.sizeBytes || 0))
    .slice(0, 8);

  return {
    sampleCount: entries.length,
    totalBytes,
    noExpiryCount,
    expiringSoonCount,
    byType,
    topPrefixes,
    largestKeys
  };
}
