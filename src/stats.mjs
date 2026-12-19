const memoryKey = '__tartilStats';

function memoryStore() {
  if (!globalThis[memoryKey]) {
    globalThis[memoryKey] = {
      manifestFetches: 0,
      verifiedInstalls: new Set(),
      copyClicks: 0,
      manifestDedupe: new Map()
    };
  }
  return globalThis[memoryKey];
}

async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

function redisConfigured(env) {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  return Boolean(url && token);
}

async function redisCommand(env, parts) {
  const base = (env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL).replace(/\/$/, '');
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  const response = await fetch(`${base}/`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify(parts)
  });
  if (!response.ok) throw new Error(`Redis HTTP ${response.status}`);
  const body = await response.json();
  if (body.error) throw new Error(body.error);
  return body.result;
}

export async function recordManifestFetch(request, env) {
  const ip = (request.headers.get('x-forwarded-for') || '')
    .split(',')[0]
    .trim();
  const ua = request.headers.get('user-agent') || '';
  const fingerprint = await sha256(`${ip}|${ua}`);
  const now = Date.now();
  const memory = memoryStore();
  const prior = memory.manifestDedupe.get(fingerprint);

  if (prior && now - prior < 5 * 60 * 1000) return false;
  memory.manifestDedupe.set(fingerprint, now);
  for (const [key, timestamp] of memory.manifestDedupe) {
    if (now - timestamp >= 5 * 60 * 1000) memory.manifestDedupe.delete(key);
  }

  if (redisConfigured(env)) {
    try {
      const result = await redisCommand(env, [
        'SET',
        `tartil:manifest:${fingerprint}`,
        '1',
        'EX',
        '300',
        'NX'
      ]);
      if (result !== 'OK') return false;
      await redisCommand(env, [
        'HINCRBY',
        'tartil:stats',
        'manifestFetches',
        '1'
      ]);
      return true;
    } catch (error) {
      console.error(JSON.stringify({
        event: 'stats_store_error',
        operation: 'manifest',
        message: error.message
      }));
    }
  }

  memory.manifestFetches += 1;
  return true;
}

export async function recordVerifiedInstall(sub, env) {
  if (!sub) return false;
  const hash = await sha256(`verified-install:${sub}`);

  if (redisConfigured(env)) {
    try {
      await redisCommand(env, ['SADD', 'tartil:verified-installs', hash]);
      return true;
    } catch (error) {
      console.error(JSON.stringify({
        event: 'stats_store_error',
        operation: 'verifiedInstall',
        message: error.message
      }));
    }
  }

  memoryStore().verifiedInstalls.add(hash);
  return true;
}

export async function recordCopyClick(env) {
  if (redisConfigured(env)) {
    try {
      await redisCommand(env, ['HINCRBY', 'tartil:stats', 'copyClicks', '1']);
      return true;
    } catch (error) {
      console.error(JSON.stringify({
        event: 'stats_store_error',
        operation: 'copy',
        message: error.message
      }));
    }
  }
  memoryStore().copyClicks += 1;
  return true;
}

export async function getStats(env) {
  if (redisConfigured(env)) {
    try {
      const [manifestFetches, copyClicks, verifiedInstalls] = await Promise.all([
        redisCommand(env, ['HGET', 'tartil:stats', 'manifestFetches']),
        redisCommand(env, ['HGET', 'tartil:stats', 'copyClicks']),
        redisCommand(env, ['SCARD', 'tartil:verified-installs'])
      ]);
      return {
        manifestFetches: Number(manifestFetches || 0),
        verifiedInstalls: Number(verifiedInstalls || 0),
        copyClicks: Number(copyClicks || 0),
        store: 'redis'
      };
    } catch (error) {
      console.error(JSON.stringify({
        event: 'stats_store_error',
        operation: 'read',
        message: error.message
      }));
    }
  }

  const memory = memoryStore();
  return {
    manifestFetches: memory.manifestFetches,
    verifiedInstalls: memory.verifiedInstalls.size,
    copyClicks: memory.copyClicks,
    store: 'memory'
  };
}
