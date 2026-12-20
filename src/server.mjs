import { createBitChordAuth } from '../bitchord-addon-auth.mjs';
import { landingHtml } from './landing.mjs';
import {
  getStats,
  recordCopyClick,
  recordManifestFetch
} from './stats.mjs';

export const MANIFEST = {
  id: 'com.holyquran.mp3quran',
  name: 'Holy Quran - MP3Quran By Abdelrahman Mohamed',
  version: '1.10.5',
  resources: ['search', 'stream', 'catalog'],
  types: ['track', 'album', 'artist', 'playlist'],
  bitchordAuth: true,
  settings: [
    {
      key: 'quality',
      type: 'select',
      label: 'Audio Quality',
      options: [
        { value: 'original', label: 'Original (best available)' },
        { value: 'mp3_64', label: 'MP3 64 kbps' },
        { value: 'opus_48', label: 'Opus 48 kbps' }
      ],
      default: 'original'
    }
  ],
  allowDownloads: true
};

const MP3QURAN_API = 'https://api.mp3quran.net/v4';
const MP3QURAN_ORIGIN = 'https://api.mp3quran.net';
const catalogueCache = new Map();
const collectionIndexCache = new Map();
const collectionIndexInFlight = new Map();
const searchResultCache = new Map();
const upstreamCooldowns = new Map();
const upstreamInFlight = new Map();
const backgroundRefreshes = new Map();
const CATALOGUE_CACHE_MS = 15 * 60 * 1000;
const CATALOGUE_STALE_MS = 6 * 60 * 60 * 1000;
const SEARCH_CACHE_MS = 3 * 60 * 1000;
const SEARCH_STALE_MS = 30 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 3200;
const CACHE_REDIS_TIMEOUT_MS = 150;
const SERVICE_STATUS_CACHE_MS = 30_000;
let cachedMp3QuranStatus = null;
const authHosts = (process.env.BITCHORD_HOSTS || 'bitchord-quran.vercel.app')
  .split(',')
  .map((host) => host.trim().toLowerCase())
  .filter(Boolean);
const bitchord = createBitChordAuth({ hosts: authHosts });
const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'Content-Type, X-BitChord-Token, X-BitChord-Proof, If-None-Match',
  'access-control-max-age': '600',
  vary: 'Origin'
};

function json(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...CORS_HEADERS,
      ...headers
    }
  });
}

function html(body) {
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      ...CORS_HEADERS
    }
  });
}

function allowedApiUrl(url) {
  const parsed = new URL(url);
  return parsed.protocol === 'https:' && parsed.origin === MP3QURAN_ORIGIN;
}

let manifestEtag;

async function getManifestEtag() {
  if (manifestEtag) return manifestEtag;
  const body = JSON.stringify(MANIFEST);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  manifestEtag = `"${Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')}"`;
  return manifestEtag;
}

function matchesEtag(header, etag) {
  return String(header || '').split(',').some((value) => {
    const candidate = value.trim();
    return candidate === '*' || candidate === etag || candidate.replace(/^W\//, '') === etag;
  });
}

function hasUsefulData(data) {
  if (Array.isArray(data)) return data.length > 0;
  if (!data || typeof data !== 'object') return false;
  const arrays = Object.values(data).filter(Array.isArray);
  return arrays.length ? arrays.some((items) => items.length > 0) : Object.keys(data).length > 0;
}

function redisCacheConfigured(env) {
  return Boolean(
    (env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL) &&
    (env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN)
  );
}

async function cacheRedisCommand(env, parts) {
  const base = (env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL).replace(/\/$/, '');
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  const response = await fetch(`${base}/`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify(parts),
    signal: AbortSignal.timeout(CACHE_REDIS_TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`Redis HTTP ${response.status}`);
  const body = await response.json();
  if (body.error) throw new Error(body.error);
  return body.result;
}

async function hashedCacheKey(group, key) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  const hash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
  return `tartil:cache:v1:${group}:${hash}`;
}

function boundedMemorySet(cache, key, value) {
  if (cache.size >= 1000 && !cache.has(key)) {
    cache.delete(cache.keys().next().value);
  }
  cache.set(key, value);
}

async function readCache(cache, key, redisKey, env) {
  let entry = cache.get(key);
  if (!entry && redisCacheConfigured(env)) {
    try {
      const value = await cacheRedisCommand(env, ['GET', redisKey]);
      if (typeof value === 'string') {
        const sharedEntry = JSON.parse(value);
        if (
          Number.isFinite(sharedEntry?.expiresAt) &&
          Number.isFinite(sharedEntry?.staleUntil) &&
          sharedEntry.staleUntil > Date.now()
        ) {
          entry = sharedEntry;
          boundedMemorySet(cache, key, entry);
        }
      }
    } catch (error) {
      console.warn(JSON.stringify({
        event: 'cache_store_error',
        operation: 'read',
        error: error.name || 'unknown'
      }));
    }
  }
  if (!entry || entry.staleUntil <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return { entry, state: entry.expiresAt > Date.now() ? 'HIT' : 'STALE' };
}

async function writeCache(cache, key, redisKey, entry, env) {
  boundedMemorySet(cache, key, entry);
  if (!redisCacheConfigured(env)) return;
  try {
    const ttlSeconds = Math.max(1, Math.ceil((entry.staleUntil - Date.now()) / 1000));
    const value = JSON.stringify(entry);
    if (value.length > 500_000) return;
    await cacheRedisCommand(env, ['SET', redisKey, value, 'EX', String(ttlSeconds)]);
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'cache_store_error',
      operation: 'write',
      error: error.name || 'unknown'
    }));
  }
}

function scheduleBackgroundRefresh(key, refresh) {
  if (backgroundRefreshes.has(key)) return;
  const pending = Promise.resolve()
    .then(refresh)
    .catch((error) => {
      console.warn(JSON.stringify({
        event: 'cache_refresh_failed',
        error: error.name || 'unknown'
      }));
    })
    .finally(() => backgroundRefreshes.delete(key));
  backgroundRefreshes.set(key, pending);
}

function addUpstreamTime(context, startedAt) {
  if (!context.metrics) return;
  const intervals = context.metrics.upstreamIntervals ||= [];
  intervals.push([startedAt, Date.now()]);
  intervals.sort((left, right) => left[0] - right[0]);
  let total = 0;
  let start = null;
  let end = null;
  for (const [intervalStart, intervalEnd] of intervals) {
    if (start === null) {
      start = intervalStart;
      end = intervalEnd;
    } else if (intervalStart <= end) {
      end = Math.max(end, intervalEnd);
    } else {
      total += end - start;
      start = intervalStart;
      end = intervalEnd;
    }
  }
  if (start !== null) total += end - start;
  context.metrics.upstreamMs = total;
}

export async function handleManifestRequest(request, env = process.env) {
  await recordManifestFetch(request, env);
  const etag = await getManifestEtag();
  const headers = {
    'content-type': 'application/json',
    'cache-control': 'public, max-age=0, must-revalidate',
    etag,
    ...CORS_HEADERS
  };
  if (matchesEtag(request.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(JSON.stringify(MANIFEST), { status: 200, headers });
}

async function getMp3QuranStatus() {
  const now = Date.now();
  if (cachedMp3QuranStatus && now - cachedMp3QuranStatus.checkedAtMs < SERVICE_STATUS_CACHE_MS) {
    return cachedMp3QuranStatus.value;
  }

  const startedAt = Date.now();
  let status = 'unavailable';
  try {
    const url = `${MP3QURAN_API}/health`;
    if (!allowedApiUrl(url)) throw new Error('MP3Quran egress is not allowlisted');
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(5000)
    });
    const body = await response.json();
    if (response.ok && body?.data?.status === 'ok') {
      status = 'operational';
    } else if (response.ok || response.status === 429 || response.status >= 500) {
      status = 'degraded';
    }
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'service_health_check_failed',
      service: 'mp3quran',
      error: error.name || 'unknown'
    }));
  }

  const value = {
    status,
    latencyMs: Date.now() - startedAt,
    checkedAt: new Date().toISOString()
  };
  cachedMp3QuranStatus = { checkedAtMs: Date.now(), value };
  return value;
}

export async function fetchMp3Quran(path, locale = 'ar', env = process.env, context = {}) {
  const isAbsolute = /^https:\/\//i.test(path);
  const normalizedPath = isAbsolute || path.startsWith('/v4/')
    ? path
    : `${MP3QURAN_API}${path.startsWith('/') ? path : `/${path}`}`;
  const parsedUrl = new URL(normalizedPath, MP3QURAN_ORIGIN);
  const endpoint = parsedUrl.pathname.slice('/v4'.length);
  if (
    !allowedApiUrl(parsedUrl.href) ||
    !parsedUrl.pathname.startsWith('/v4/') ||
    !/^\/(?:surahs|recitations|reciters|moshafs|mushafs|search|health|qiraahs|riwayahs)(?:\/[a-z0-9._~-]+)*$/i.test(endpoint)
  ) {
    throw new Error('MP3Quran egress is not allowlisted');
  }
  if (/^\/(?:surahs|recitations|reciters|moshafs|mushafs|search)$/.test(endpoint) &&
      !parsedUrl.searchParams.has('locale')) {
    parsedUrl.searchParams.set('locale', locale);
  }

  const url = parsedUrl.href;
  const cacheKey = url;
  const redisKey = await hashedCacheKey('catalogue', cacheKey);
  const cacheResult = await readCache(catalogueCache, cacheKey, redisKey, env);
  const cached = cacheResult?.entry;
  const now = Date.now();
  const cooldown = upstreamCooldowns.get(cacheKey);
  if (cooldown && cooldown.until > now) {
    if (cached) {
      if (context.metrics) {
        context.metrics.cacheHit = true;
        context.metrics.retryAfter = String(Math.max(1, Math.ceil((cooldown.until - now) / 1000)));
      }
      return cached.value;
    }
    const error = new Error(`MP3Quran API returned ${cooldown.status}`);
    error.status = cooldown.status;
    error.retryAfter = String(Math.max(1, Math.ceil((cooldown.until - now) / 1000)));
    throw error;
  }
  if (cacheResult?.state === 'HIT') {
    if (context.metrics) context.metrics.cacheHit = true;
    return cached.value;
  }
  if (cacheResult?.state === 'STALE' && !context.forceRefresh) {
    if (context.metrics) {
      context.metrics.cacheHit = true;
      context.metrics.cacheStale = true;
    }
    scheduleBackgroundRefresh(`catalogue:${cacheKey}`, () =>
      fetchMp3Quran(path, locale, env, {
        ...context,
        deadlineMs: Date.now() + UPSTREAM_TIMEOUT_MS,
        forceRefresh: true,
        metrics: null
      })
    );
    return cached.value;
  }
  const pendingRequest = upstreamInFlight.get(cacheKey);
  if (pendingRequest) return pendingRequest;

  const headers = { accept: 'application/json' };
  if (cached?.etag) headers['if-none-match'] = cached.etag;
  const remainingMs = context.deadlineMs ? context.deadlineMs - Date.now() : UPSTREAM_TIMEOUT_MS;
  const timeoutMs = Math.min(context.timeoutMs || UPSTREAM_TIMEOUT_MS, remainingMs);
  if (timeoutMs <= 0) {
    const error = new Error('MP3Quran request exceeded its deadline');
    error.name = 'TimeoutError';
    error.status = 504;
    error.retryAfter = '1';
    throw error;
  }
  const request = (async () => {
    const startedAt = Date.now();
    let upstreamTimeRecorded = false;
    const recordUpstreamTime = () => {
      if (upstreamTimeRecorded) return;
      upstreamTimeRecorded = true;
      addUpstreamTime(context, startedAt);
    };
    let response;
    try {
      response = await fetch(url, {
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (error) {
      recordUpstreamTime();
      if (context.metrics) context.metrics.upstreamFailure = true;
      if (error.name === 'TimeoutError' || error.name === 'AbortError') {
        error.status = 504;
        error.retryAfter = '1';
      }
      if (context.metrics && error.retryAfter) {
        context.metrics.retryAfter = error.retryAfter;
      }
      throw error;
    }

    if (response.status === 429 || response.status >= 500) {
      recordUpstreamTime();
      if (context.metrics) context.metrics.upstreamFailure = true;
      const retryAfter = response.headers.get('retry-after') || '1';
      if (context.metrics) context.metrics.retryAfter = retryAfter;
      const retryAt = /^\d+(?:\.\d+)?$/.test(retryAfter)
        ? Date.now() + Math.max(0, Number(retryAfter) * 1000)
        : Date.parse(retryAfter);
      upstreamCooldowns.set(cacheKey, {
        status: response.status,
        until: Number.isFinite(retryAt) ? Math.max(Date.now(), retryAt) : Date.now() + 1000
      });
      const error = new Error(`MP3Quran API returned ${response.status}`);
      error.status = response.status;
      error.retryAfter = retryAfter;
      throw error;
    }
    if (response.status === 304 && cached) {
      recordUpstreamTime();
      const refreshedAt = Date.now();
      const entry = {
        ...cached,
        expiresAt: refreshedAt + CATALOGUE_CACHE_MS,
        staleUntil: refreshedAt + CATALOGUE_STALE_MS
      };
      upstreamCooldowns.delete(cacheKey);
      await writeCache(catalogueCache, cacheKey, redisKey, entry, env);
      return cached.value;
    }
    if (!response.ok) {
      recordUpstreamTime();
      const error = new Error(`MP3Quran API returned ${response.status}`);
      error.status = response.status;
      throw error;
    }

    let value;
    try {
      value = await response.json();
    } catch (error) {
      recordUpstreamTime();
      if (context.metrics) context.metrics.upstreamFailure = true;
      throw error;
    }
    recordUpstreamTime();
    if (!hasUsefulData(value?.data)) {
      upstreamCooldowns.delete(cacheKey);
      return value;
    }
    const storedAt = Date.now();
    const entry = {
      value,
      etag: response.headers.get('etag'),
      expiresAt: storedAt + CATALOGUE_CACHE_MS,
      staleUntil: storedAt + CATALOGUE_STALE_MS
    };
    await writeCache(catalogueCache, cacheKey, redisKey, entry, env);
    upstreamCooldowns.delete(cacheKey);
    return value;
  })();
  upstreamInFlight.set(cacheKey, request);
  try {
    return await request;
  } finally {
    upstreamInFlight.delete(cacheKey);
  }
}

async function fetchAllPages(path, locale, env, context = {}) {
  const items = [];
  const seenPages = new Set();
  let firstDocument = null;
  let next = path;
  for (let page = 0; next && page < 50; page += 1) {
    const isAbsolute = /^https:\/\//i.test(next);
    const normalizedPath = isAbsolute || next.startsWith('/v4/')
      ? next
      : `${MP3QURAN_API}${next.startsWith('/') ? next : `/${next}`}`;
    const pageUrl = new URL(normalizedPath, MP3QURAN_ORIGIN).href;
    if (seenPages.has(pageUrl)) throw new Error('MP3Quran pagination loop detected');
    seenPages.add(pageUrl);
    const document = await fetchMp3Quran(next, locale, env, context);
    if (!firstDocument) firstDocument = document;
    if (Array.isArray(document?.data)) items.push(...document.data);
    next = document?.links?.next || null;
  }
  if (next) throw new Error('MP3Quran pagination exceeded the page limit');
  const unique = new Map();
  for (const item of items) {
    const key = item?.code ?? item?.number ?? JSON.stringify(item);
    if (!unique.has(key)) unique.set(key, item);
  }
  return { ...(firstDocument || {}), data: [...unique.values()], links: {} };
}

async function fetchCatalogue(path, locale = 'ar', env = process.env, context = {}) {
  try {
    const document = await fetchAllPages(path, locale, env, context);
    if (document.data.length || locale === 'en') return document;
    return fetchAllPages(path, 'en', env, context);
  } catch (error) {
    if (locale !== 'en' && error.status !== 429 && error.status !== 503 &&
        error.status !== 504 && (!context.deadlineMs || Date.now() < context.deadlineMs)) {
      return fetchAllPages(path, 'en', env, context);
    }
    throw error;
  }
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئي]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const queryStopWords = new Set([
  'a', 'al', 'el', 'an', 'as', 'at', 'ad', 'ar', 'az', 'the', 'sheikh',
  'shaikh', 'sheik', 'qari', 'quran', 'surah', 'sura', 'surat', 'chapter',
  'reciter', 'الشيخ', 'شيخ', 'فضيله',
  'القارئ', 'القاري', 'سوره', 'سورة', 'القران', 'قران',
  'تلاوه', 'تلاوات', 'نادر', 'نادره', 'نوادر', 'متنوع', 'متنوعه',
  'rare', 'various', 'compilation', 'collection'
]);

function compactText(value) {
  return normalizeText(value).replace(/\s/g, '');
}

function riwayahLabel(recitation) {
  const names = (recitation.riwayahs || []).map((item) => item.name).filter(Boolean);
  if (names.length) return names.join('، ');
  return recitation.qiraahs?.[0] || 'غير محدد';
}

function albumLabel(recitation) {
  const riwayah = riwayahLabel(recitation);
  const style = recitation.style ? String(recitation.style) : '';
  return [riwayah, style].filter(Boolean).join(' — ');
}

function decodeCursor(cursor) {
  try {
    if (!cursor || cursor.length > 64) return 0;
    const base64 = cursor.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
    const value = Number(decoded);
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  } catch {
    return 0;
  }
}

function encodeCursor(offset) {
  return btoa(String(offset)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function durationSecondsFromMs(durationMs) {
  const value = Number(durationMs);
  return Number.isFinite(value) && value > 0 ? Math.round(value / 1000) : 0;
}

function tierUrl(files, tier) {
  const entry = files?.[tier];
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry.url === 'string') return entry.url;
  return null;
}

function audioFormat(tier, entry, url) {
  const mimeType = String(entry?.mime_type || entry?.mimeType || '').toLowerCase();
  const declared = String(entry?.format || entry?.codec || '').toLowerCase();
  const path = (() => {
    try {
      return new URL(url).pathname.toLowerCase();
    } catch {
      return String(url || '').split('?')[0].toLowerCase();
    }
  })();
  const extension = /\.([a-z0-9]+)$/.exec(path)?.[1];
  const hint = declared || mimeType;
  if (hint.includes('flac') || extension === 'flac') return 'flac';
  if (hint.includes('opus') || extension === 'opus') return 'opus';
  if (hint.includes('ogg') || extension === 'ogg') return 'opus';
  if (hint.includes('mpeg') || hint.includes('mp3') || extension === 'mp3') return 'mp3';
  if (hint.includes('aac') || extension === 'aac') return 'aac';
  if (hint.includes('mp4') || extension === 'm4a' || extension === 'mp4') return 'm4a';
  if (tier === 'opus_48') return 'opus';
  if (tier === 'mp3_64') return 'mp3';
  return null;
}

function mimeTypeFor(format, entry) {
  const declared = entry?.mime_type || entry?.mimeType;
  if (typeof declared === 'string' && declared.startsWith('audio/')) return declared;
  return {
    flac: 'audio/flac',
    opus: 'audio/ogg',
    mp3: 'audio/mpeg',
    aac: 'audio/aac',
    m4a: 'audio/mp4'
  }[format] || null;
}

function bitrateKbps(entry) {
  const kbps = Number(entry?.bitrate_kbps ?? entry?.bitrateKbps);
  if (Number.isFinite(kbps) && kbps > 0) return kbps;
  const raw = Number(entry?.bitrate);
  if (Number.isFinite(raw) && raw > 0) return raw > 3000 ? raw / 1000 : raw;
  return null;
}

const AUDIO_TIERS = ['original', 'mp3_64', 'opus_48'];

export function availableAudioTiers(files) {
  return AUDIO_TIERS.flatMap((tier) => {
    const url = tierUrl(files, tier);
    if (!url) return [];
    const entry = files[tier];
    const format = audioFormat(tier, entry, url);
    const bytes = entry?.bytes;
    return [{
      tier,
      format: format || tier,
      codec: format,
      mimeType: mimeTypeFor(format, entry),
      bitrateKbps: bitrateKbps(entry),
      sizeBytes: Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null,
      sha256: typeof entry?.sha256 === 'string' ? entry.sha256 : null
    }];
  });
}

function qualityOrder(preference) {
  const normalized = String(preference || 'original').toLowerCase();
  if (['lossless', 'flac'].includes(normalized)) return ['original', 'mp3_64', 'opus_48'];
  if (normalized === 'mp3_64' || normalized === 'low' || normalized === 'low_mp3_64') {
    return ['mp3_64', 'opus_48', 'original'];
  }
  if (normalized === 'opus_48' || normalized === 'low_opus_48') {
    return ['opus_48', 'mp3_64', 'original'];
  }
  return ['original', 'mp3_64', 'opus_48'];
}

export function selectAudioTier(files, preference = 'original') {
  const losslessRequested = ['lossless', 'flac'].includes(String(preference || '').toLowerCase());
  for (const tier of qualityOrder(preference)) {
    const url = tierUrl(files, tier);
    if (!url) continue;
    const entry = files[tier];
    const format = audioFormat(tier, entry, url);
    if (losslessRequested && format !== 'flac') continue;
    return {
      tier,
      url,
      format: format || tier,
      codec: format,
      mimeType: mimeTypeFor(format, entry),
      bitrateKbps: bitrateKbps(entry),
      sizeBytes: Number.isSafeInteger(entry?.bytes) && entry.bytes >= 0 ? entry.bytes : null,
      sha256: typeof entry?.sha256 === 'string' ? entry.sha256 : null,
      entry
    };
  }
  return null;
}

function audioQuality(selection) {
  if (selection.format === 'flac') return 'LOSSLESS';
  if (selection.tier === 'mp3_64' || selection.tier === 'opus_48') return 'LOW';
  if (selection.bitrateKbps === null) return selection.tier;
  return selection.bitrateKbps >= 192 ? 'HIGH' : 'LOW';
}

function artworkUrl(origin, recitation, surah) {
  const id = encodeURIComponent(`${recitation.code}:${surah.number}`);
  const params = new URLSearchParams({
    title: surah.name || `Surah ${surah.number}`,
    artist: recitation.reciter?.name || recitation.code
  });
  return `${origin}/artwork/${id}?${params}`;
}

function reciterCodeOf(recitation) {
  return recitation.reciter?.code || String(recitation.code || '').split('/')[0];
}

function recitationCoverage(recitation) {
  const values = recitation.coverage?.surahs || [];
  return [...new Set(values.map((value) =>
    Number(typeof value === 'object' ? value.number ?? value.surah_number : value)
  ).filter((number) => Number.isInteger(number) && number >= 1 && number <= 114))].sort((a, b) => a - b);
}

function styleLabel(style) {
  const labels = {
    murattal: 'مرتل',
    mujawwad: 'مجود',
    tadabbur: 'تدبر',
    hazin: 'حزين',
    warsh: 'ورش'
  };
  const value = String(style || '').trim();
  return labels[value.toLowerCase()] || value;
}

function collectionVariants(recitation) {
  const riwayahs = Array.isArray(recitation.riwayahs) && recitation.riwayahs.length
    ? recitation.riwayahs
    : [{ code: 'all', name: riwayahLabel(recitation) }];
  return riwayahs.map((riwayah) => {
    const riwayahCode = String(riwayah.code || normalizeText(riwayah.name) || 'all')
      .toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'all';
    const style = String(recitation.style || '').trim();
    return {
      id: `${String(recitation.code).replace(/\//g, '--')}--${riwayahCode}--${String(style || 'default').toLowerCase()}`,
      recitationCode: recitation.code,
      recitation,
      riwayah,
      artistId: reciterCodeOf(recitation),
      title: [recitation.reciter?.name || reciterCodeOf(recitation), riwayah.name, styleLabel(style)]
        .filter(Boolean).join(' — '),
      album: [riwayah.name, styleLabel(style)].filter(Boolean).join(' — '),
      trackCount: recitationCoverage(recitation).length,
      artworkURL: null
    };
  });
}

function artistArtwork(origin, reciter) {
  const id = encodeURIComponent(`${reciter.code}/r1:1`);
  const params = new URLSearchParams({ title: reciter.name || reciter.code, artist: reciter.name || reciter.code });
  return `${origin}/artwork/${id}?${params}`;
}

function playlistArtwork(origin, id, title) {
  const params = new URLSearchParams({
    title: title || id,
    artist: 'MP3Quran v4 / Tartil'
  });
  return `${origin}/artwork/${encodeURIComponent('quran/r1:1')}?${params}`;
}

function describeArtist(reciter, recitations, origin) {
  const related = recitations.filter((item) => reciterCodeOf(item) === reciter.code);
  const riwayahs = new Map();
  const styles = new Set();
  let trackCount = 0;
  for (const recitation of related) {
    trackCount += recitationCoverage(recitation).length;
    for (const riwayah of recitation.riwayahs || []) {
      if (riwayah.code || riwayah.name) riwayahs.set(riwayah.code || riwayah.name, riwayah);
    }
    if (recitation.style) styles.add(recitation.style);
  }
  return {
    id: reciter.code,
    type: 'artist',
    name: reciter.name || reciter.code,
    title: reciter.name || reciter.code,
    description: `تلاوات ${reciter.name || reciter.code} من MP3Quran`,
    artworkURL: artistArtwork(origin, reciter),
    styles: [...styles].sort(),
    riwayahs: [...riwayahs.values()],
    mushafCount: collectionVariantsFor(related).length,
    trackCount
  };
}

function collectionVariantsFor(recitations) {
  return recitations.flatMap(collectionVariants);
}

function sectionContains(surah, kind, number) {
  if (kind === 'thulth') {
    const juzRange = surah?.juzs;
    const range = number === 1 ? [1, 10] : number === 2 ? [11, 20] : [21, 30];
    return Number.isFinite(juzRange?.start) && Number.isFinite(juzRange?.end) &&
      juzRange.end >= range[0] && juzRange.start <= range[1];
  }
  const entries = surah?.[`${kind}s`];
  if (!entries) return false;
  if (!Array.isArray(entries)) {
    const start = Number(entries.start ?? entries.start_number);
    const end = Number(entries.end ?? entries.end_number ?? entries.start);
    return Number.isFinite(start) && Number.isFinite(end) && number >= start && number <= end;
  }
  return entries.some((entry) => {
    const value = typeof entry === 'object'
      ? Number(entry.number ?? entry.code ?? entry.start ?? entry.start_number)
      : Number(entry);
    const end = typeof entry === 'object'
      ? Number(entry.end ?? entry.end_number ?? entry.number ?? value)
      : value;
    return Number.isFinite(value) && number >= value && number <= end;
  });
}

function playlistDescriptors(recitations, surahs, collections) {
  const playlists = collections
    .filter((collection) => collection.trackCount === 114)
    .map((collection) => ({
      id: `full:${collection.id}`,
      type: 'playlist',
      title: `المصحف الكامل — ${collection.title}`,
      description: `المصحف المرتل كاملًا بصوت ${collection.recitation.reciter?.name || collection.artistId}`,
      artworkURL: collection.artworkURL,
      creator: 'MP3Quran v4 / Tartil',
      trackCount: collection.trackCount,
      collectionId: collection.id
    }));

  for (const [kind, count, label] of [
    ['juz', 30, 'الجزء'],
    ['hizb', 60, 'الحزب'],
    ['thulth', 3, 'الثلث']
  ]) {
    for (let number = 1; number <= count; number++) {
      const surahNumbers = new Set(surahs.filter((surah) => sectionContains(surah, kind, number))
        .map((surah) => Number(surah.number)));
      const trackCount = recitations.reduce((total, recitation) =>
        total + recitationCoverage(recitation).filter((surahNumber) => surahNumbers.has(surahNumber)).length, 0);
      playlists.push({
        id: `${kind}:${number}`,
        type: 'playlist',
        title: `${label} ${number}`,
        description: `تلاوات متاحة ضمن ${label} ${number}`,
        artworkURL: null,
        creator: 'MP3Quran v4 / Tartil',
        trackCount,
        section: { kind, number }
      });
    }
  }

  for (const style of ['murattal', 'mujawwad', 'tadabbur', 'hazin', 'warsh']) {
    const matching = recitations.filter((recitation) =>
      normalizeText(`${recitation.style || ''} ${(recitation.riwayahs || []).map((item) => item.name).join(' ')}`)
        .includes(normalizeText(style)) ||
      (style === 'warsh' && (recitation.riwayahs || []).some((item) =>
        normalizeText(item.name).includes(normalizeText('ورش'))
      ))
    );
    playlists.push({
      id: `style:${style}`,
      type: 'playlist',
      title: `تلاوات ${styleLabel(style)}`,
      description: `تلاوات مصنفة بأسلوب ${styleLabel(style)}`,
      artworkURL: null,
      creator: 'MP3Quran v4 / Tartil',
      trackCount: matching.reduce((total, recitation) => total + recitationCoverage(recitation).length, 0),
      style
    });
  }
  return playlists.sort((a, b) => a.id.localeCompare(b.id));
}

async function loadCollectionIndex(locale, env, context = {}) {
  const cached = collectionIndexCache.get(locale);
  if (cached && cached.expiresAt > Date.now()) return cached.index;
  const pending = collectionIndexInFlight.get(locale);
  if (pending) return pending;

  const task = Promise.all([
    fetchCatalogue('/reciters', locale, env, context),
    fetchCatalogue('/recitations', locale, env, context),
    fetchCatalogue('/surahs', locale, env, context)
  ]).then(([reciterDocument, recitationDocument, surahDocument]) => {
    const reciters = [...(reciterDocument.data || [])].filter((item) => item.code)
      .sort((a, b) => String(a.code).localeCompare(String(b.code)));
    const recitations = [...(recitationDocument.data || [])].filter((item) => item.code)
      .sort((a, b) => String(a.code).localeCompare(String(b.code)));
    const surahs = [...(surahDocument.data || [])].filter((item) => Number.isInteger(Number(item.number)))
      .sort((a, b) => Number(a.number) - Number(b.number));
    const collections = collectionVariantsFor(recitations)
      .sort((a, b) => a.id.localeCompare(b.id));
    const index = {
      reciters,
      recitations,
      surahs,
      collections,
      playlists: playlistDescriptors(recitations, surahs, collections)
    };
    collectionIndexCache.set(locale, { index, expiresAt: Date.now() + 5 * 60 * 1000 });
    return index;
  }).finally(() => collectionIndexInFlight.delete(locale));
  collectionIndexInFlight.set(locale, task);
  return task;
}

function mediaUrlForTrack(recitation, surahNumber, selection) {
  let path = selection?.url;
  if (!path) return null;
  path = path.replace(/\{surah(?::(\d+)d)?\}/gi, (_match, width) =>
    String(surahNumber).padStart(Number(width) || 0, '0')
  );
  if (/^https:\/\//i.test(path)) return path;
  const base = selection.entry?.base_url || selection.entry?.baseUrl ||
    recitation.audio?.base ||
    recitation.audio?.base_url || recitation.audio?.baseUrl ||
    recitation.audio?.files?.base || recitation.audio?.files?.base_url ||
    recitation.audio?.files?.baseUrl;
  if (!base) return null;
  try {
    const url = new URL(path, base.endsWith('/') ? base : `${base}/`);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function cachedSurahDetail(recitation, surahNumber) {
  const path = `${MP3QURAN_API}/recitations/${recitation.code}/surahs/${surahNumber}`;
  return catalogueCache.get(path)?.value?.data || null;
}

function buildCollectionTrack(recitation, surah, origin, quality = 'original', collection = null) {
  const detail = cachedSurahDetail(recitation, Number(surah.number));
  const files = detail?.files || recitation.audio?.files || recitation.files;
  const selection = selectAudioTier(files, quality);
  const streamURL = mediaUrlForTrack(recitation, Number(surah.number), selection);
  const durationSec = durationSecondsFromMs(detail?.duration_ms ?? detail?.durationMs) ||
    (Number(detail?.duration) > 0 ? Math.round(Number(detail.duration)) : null);
  const artwork = artworkUrl(origin, recitation, surah);
  const album = collection || collectionVariants(recitation)[0];
  const revelation = String(
    surah.revelation ?? surah.revelation_type ?? surah.revelationType ?? ''
  ).toLowerCase();
  return {
    id: `${recitation.code}:${surah.number}`,
    type: 'track',
    title: surah.name || `سورة ${surah.number}`,
    artist: recitation.reciter?.name || reciterCodeOf(recitation),
    artistId: reciterCodeOf(recitation),
    album: album?.album || albumLabel(recitation),
    albumId: album?.id || null,
    duration: durationSec,
    durationSec,
    ayahCount: Number(surah.ayah_count ?? surah.ayahCount) || null,
    revelationType: ['makki', 'madani'].includes(revelation) ? revelation : null,
    codec: selection?.codec || null,
    format: selection?.format || null,
    bitrateKbps: selection?.bitrateKbps ?? null,
    sizeBytes: selection?.sizeBytes ?? null,
    sha256: selection?.sha256 ?? null,
    availableQualities: availableAudioTiers(files),
    timings: Array.isArray(detail?.timings)
      ? detail.timings
      : recitation.has_ayah_timings ? ['ayah'] : [],
    tariq: recitation.tariq || null,
    wajh: recitation.wajh || null,
    occasion: recitation.occasion || null,
    recordedYear: Number(recitation.recorded_year) || null,
    place: [recitation.place_city, recitation.place_country].filter(Boolean).join(', ') || null,
    artworkURL: artwork,
    streamURL
  };
}

function collectionTracks(collection, index, origin, quality = 'original') {
  const surahNumbers = new Set(recitationCoverage(collection.recitation));
  return index.surahs.filter((surah) => surahNumbers.has(Number(surah.number)))
    .map((surah) => buildCollectionTrack(collection.recitation, surah, origin, quality, collection))
    .filter((track) => track.streamURL);
}

function searchCollections(candidates, origin, query) {
  const recitations = [...new Map(candidates.map(({ recitation }) =>
    [recitation.code, recitation])).values()];
  const artists = new Map();
  const albums = new Map();
  for (const recitation of recitations) {
    const artistId = reciterCodeOf(recitation);
    if (!artists.has(artistId)) {
      artists.set(artistId, describeArtist({
        code: artistId,
        name: recitation.reciter?.name || artistId
      }, recitations, origin));
    }
    for (const collection of collectionVariants(recitation)) {
      const surahNumber = recitationCoverage(recitation)[0];
      const surah = surahNumber
        ? candidates.find((candidate) =>
          candidate.recitation.code === recitation.code &&
          Number(candidate.surah.number) === surahNumber)?.surah
        : null;
      const album = {
        id: collection.id,
        type: 'album',
        title: collection.title,
        name: collection.title,
        artist: recitation.reciter?.name || artistId,
        artistId,
        album: collection.album,
        description: `تلاوات ${recitation.reciter?.name || artistId} — ${collection.album}`,
        artworkURL: artworkUrl(origin, recitation, surah || { number: surahNumber || 1 }),
        trackCount: collection.trackCount
      };
      albums.set(album.id, album);
    }
  }
  const playlists = [...albums.values()].filter((album) => album.trackCount === 114).map((album) => ({
    id: `full:${album.id}`,
    type: 'playlist',
    title: `المصحف الكامل — ${album.title}`,
    description: album.description,
    artworkURL: album.artworkURL,
    creator: 'MP3Quran v4 / Tartil',
    trackCount: album.trackCount
  }));
  const profile = parseSearchQuery(query);
  if (profile.style) {
    playlists.push({
      id: `style:${profile.style}`,
      type: 'playlist',
      title: `تلاوات ${styleLabel(profile.style)}`,
      description: `تلاوات مصنفة بأسلوب ${styleLabel(profile.style)}`,
      artworkURL: playlistArtwork(origin, `style:${profile.style}`, `تلاوات ${styleLabel(profile.style)}`),
      creator: 'MP3Quran v4 / Tartil',
      trackCount: recitations.filter((item) => item.style === profile.style)
        .reduce((total, item) => total + recitationCoverage(item).length, 0)
    });
  }
  return {
    artists: [...artists.values()],
    albums: [...albums.values()],
    playlists
  };
}

function collectionDescriptor(collection, origin) {
  const recitation = collection.recitation;
  const reciterName = recitation.reciter?.name || collection.artistId;
  return {
    id: collection.id,
    recitationCode: collection.recitationCode,
    type: 'album',
    artistId: collection.artistId,
    name: collection.title,
    title: collection.title,
    artist: recitation.reciter?.name || collection.artistId,
    album: collection.album,
    description: collection.trackCount === 114
      ? `المصحف المرتل كاملًا بصوت ${reciterName}`
      : `تلاوات ${reciterName} المتاحة في ${collection.trackCount} سورة`,
    creator: 'MP3Quran v4 / Tartil',
    artworkURL: artistArtwork(origin, {
      code: collection.artistId,
      name: reciterName
    }),
    styles: recitation.style ? [recitation.style] : [],
    riwayah: collection.riwayah?.name || null,
    riwayahCode: collection.riwayah?.code || null,
    trackCount: collection.trackCount
  };
}

function safePathId(url) {
  const segment = url.pathname.split('/').filter(Boolean).at(-1) || '';
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

function pagination(url, total, skip, limit) {
  const nextSkip = skip + limit;
  if (nextSkip >= total) return {};
  const next = new URL(url);
  next.searchParams.set('skip', String(nextSkip));
  return { next: next.href };
}

function pageParameters(url, defaultLimit = 100) {
  const skipValue = url.searchParams.get('skip') || '0';
  const limitValue = url.searchParams.get('limit') || String(defaultLimit);
  const skip = Number(skipValue);
  const limit = Number(limitValue);
  if (!Number.isSafeInteger(skip) || skip < 0 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 500) return null;
  return { skip, limit };
}

async function collectionRequest(request, env) {
  const url = new URL(request.url);
  const locale = url.searchParams.get('locale') === 'en' ? 'en' : 'ar';
  const origin = url.origin;
  const quality = url.searchParams.get('quality') || 'original';
  const id = safePathId(url);
  if (id === null) return json({ error: 'invalid_id' }, 400);
  const index = await loadCollectionIndex(locale, env, {
    deadlineMs: Date.now() + UPSTREAM_TIMEOUT_MS,
    origin
  });

  if (url.pathname.startsWith('/catalog/')) {
    const page = pageParameters(url, 100);
    if (!page || page.limit !== 100) return json({ error: 'invalid_pagination' }, 400);
    const reciters = index.reciters.map((reciter) =>
      describeArtist(reciter, index.recitations, origin)
    );
    const mushafs = index.collections.map((collection) => collectionDescriptor(collection, origin));
    const playlists = index.playlists.map((playlist) => {
      const collection = playlist.collectionId
        ? index.collections.find((item) => item.id === playlist.collectionId)
        : null;
      return {
        ...playlist,
        artworkURL: collection
          ? artistArtwork(origin, {
            code: collection.artistId,
            name: collection.recitation.reciter?.name
          })
          : playlistArtwork(origin, playlist.id, playlist.title)
      };
    });
    const items = [...reciters, ...mushafs, ...playlists];
    const selected = items.slice(page.skip, page.skip + page.limit);
    const reciterItems = selected.filter((item) => item.type === 'artist');
    const mushafItems = selected.filter((item) => item.type === 'album');
    const playlistItems = selected.filter((item) => item.type === 'playlist');
    const links = pagination(url, items.length, page.skip, page.limit);
    return json({
      id,
      reciters: reciterItems,
      mushafs: mushafItems,
      playlists: playlistItems,
      total: items.length,
      skip: page.skip,
      limit: page.limit,
      ...(Object.keys(links).length ? { links } : {})
    }, 200, { 'cache-control': 'private, no-store' });
  }

  if (url.pathname.startsWith('/artist/')) {
    const reciter = index.reciters.find((item) => item.code === id);
    if (!reciter) return json({ error: 'not_found' }, 404);
    const page = pageParameters(url);
    if (!page) return json({ error: 'invalid_pagination' }, 400);
    const recitations = index.recitations.filter((item) => reciterCodeOf(item) === id);
    const trackMap = new Map();
    for (const recitation of recitations) {
      const collection = collectionVariants(recitation)[0];
      if (!collection) continue;
      for (const track of collectionTracks(collection, index, origin, quality)) {
        trackMap.set(track.id, track);
      }
    }
    const tracks = [...trackMap.values()].sort((a, b) =>
      Number(a.id.slice(a.id.lastIndexOf(':') + 1)) -
        Number(b.id.slice(b.id.lastIndexOf(':') + 1)) || a.id.localeCompare(b.id)
    );
    const albums = collectionVariantsFor(recitations)
      .map((collection) => collectionDescriptor(collection, origin));
    const links = pagination(url, tracks.length, page.skip, page.limit);
    return json({
      ...describeArtist(reciter, index.recitations, origin),
      albums,
      tracks: tracks.slice(page.skip, page.skip + page.limit),
      trackCount: tracks.length,
      skip: page.skip,
      limit: page.limit,
      ...(Object.keys(links).length ? { links } : {})
    }, 200, { 'cache-control': 'private, no-store' });
  }

  if (url.pathname.startsWith('/album/')) {
    const collection = index.collections.find((item) => item.id === id);
    if (!collection) return json({ error: 'not_found' }, 404);
    const descriptor = collectionDescriptor(collection, origin);
    const tracks = collectionTracks(collection, index, origin, quality);
    return json({
      id: collection.id,
      title: descriptor.title,
      description: descriptor.description,
      artworkURL: descriptor.artworkURL,
      creator: descriptor.creator,
      artist: descriptor.artist,
      artistId: collection.artistId,
      album: collection.album,
      styles: descriptor.styles,
      riwayahs: collection.recitation.riwayahs || [],
      trackCount: collection.trackCount,
      tracks
    }, 200, { 'cache-control': 'private, no-store' });
  }

  if (url.pathname.startsWith('/playlist/')) {
    const page = pageParameters(url);
    if (!page) return json({ error: 'invalid_pagination' }, 400);
    const [kind, value] = id.split(':', 2);
    let playlist;
    let allTracks = [];
    if (kind === 'full') {
      const collection = index.collections.find((item) => item.id === value);
      if (!collection) return json({ error: 'not_found' }, 404);
      const fullPlaylist = index.playlists.find((item) => item.id === id);
      if (!fullPlaylist) return json({ error: 'not_found' }, 404);
      playlist = {
        ...fullPlaylist,
        artworkURL: collectionDescriptor(collection, origin).artworkURL
      };
      allTracks = collectionTracks(collection, index, origin, quality);
    } else {
      playlist = index.playlists.find((item) => item.id === id);
      if (!playlist) return json({ error: 'not_found' }, 404);
      let selectedRecitations = index.recitations;
      if (kind === 'style') {
        selectedRecitations = index.recitations.filter((item) =>
          item.style === value ||
          (value === 'warsh' && (item.riwayahs || []).some((riwayah) =>
            normalizeText(riwayah.name).includes(normalizeText('ورش'))
          ))
        );
      }
      const surahNumbers = kind === 'style' ? null : new Set(index.surahs
        .filter((surah) => sectionContains(surah, kind, Number(value)))
        .map((surah) => Number(surah.number)));
      allTracks = selectedRecitations.flatMap((recitation) =>
        index.surahs.filter((surah) =>
          recitationCoverage(recitation).includes(Number(surah.number)) &&
          (!surahNumbers || surahNumbers.has(Number(surah.number)))
        ).map((surah) => buildCollectionTrack(recitation, surah, origin, quality))
      ).filter((track) => track.streamURL);
    }
    allTracks.sort((a, b) => a.artist.localeCompare(b.artist) ||
      a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
    const links = pagination(url, allTracks.length, page.skip, page.limit);
    return json({
      id,
      title: playlist.title,
      description: playlist.description,
      artworkURL: playlist.artworkURL || playlistArtwork(origin, id, playlist.title),
      creator: 'MP3Quran v4 / Tartil',
      trackCount: allTracks.length,
      tracks: allTracks.slice(page.skip, page.skip + page.limit),
      skip: page.skip,
      limit: page.limit,
      ...(Object.keys(links).length ? { links } : {})
    }, 200, { 'cache-control': 'private, no-store' });
  }

  return json({ error: 'not_found' }, 404);
}

function escapeXml(value) {
  return String(value || '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;'
  })[character]);
}

function artworkResponse(request) {
  const url = new URL(request.url);
  let id;
  try {
    id = decodeURIComponent(url.pathname.slice('/artwork/'.length));
  } catch {
    return new Response('Not found', { status: 404 });
  }
  if (!parseTrackId(id)) return new Response('Not found', { status: 404 });
  const title = escapeXml((url.searchParams.get('title') || 'Holy Quran').slice(0, 80));
  const artist = escapeXml((url.searchParams.get('artist') || 'Tartil').slice(0, 80));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640"><rect width="640" height="640" rx="48" fill="#111827"/><circle cx="320" cy="254" r="152" fill="#152d28" stroke="#bfa76a" stroke-width="2"/><path d="M225 190h190v136H225z" fill="none" stroke="#d7c58c" stroke-width="8"/><path d="M250 220h140M250 250h140M250 280h100" stroke="#d7c58c" stroke-width="7" stroke-linecap="round"/><text x="320" y="470" fill="#f3ead1" font-size="32" text-anchor="middle" font-family="serif">${title}</text><text x="320" y="520" fill="#b9c3d0" font-size="23" text-anchor="middle" font-family="sans-serif">${artist}</text></svg>`;
  return new Response(svg, {
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'cache-control': 'public, max-age=86400',
      ...CORS_HEADERS
    }
  });
}

const surahSearchAliases = new Map([
  [1, ['الفاتحة', 'fatihah', 'al fatihah']],
  [2, ['البقرة', 'baqarah', 'al baqarah']],
  [3, ['ال عمران', 'آل عمران', 'aal imran', 'al imran']],
  [4, ['النساء', 'nisa', 'an nisa']],
  [5, ['المائدة', 'maidah', 'al maidah']],
  [6, ['الانعام', 'الأنعام', 'anam', 'al anam']],
  [7, ['الأعراف', 'araf', 'al araf']],
  [8, ['الانفال', 'الأنفال', 'anfal', 'al anfala']],
  [9, ['التوبه', 'التوبة', 'tawbah', 'at tawbah']],
  [10, ['يونس', 'yunus']],
  [11, ['هود', 'hood', 'hud']],
  [12, ['يوسف', 'yusuf']],
  [13, ['الرعد', 'rad', 'ar rad']],
  [14, ['ابراهيم', 'إبراهيم', 'ibrahim']],
  [15, ['الحجر', 'hijr', 'al hijr']],
  [16, ['النحل', 'nahl', 'an nahl']],
  [17, ['الاسراء', 'الإسراء', 'isra', 'al isra']],
  [18, ['الكهف', 'kahf', 'al kahf']],
  [19, ['مريم', 'maryam']],
  [20, ['طه', 'taha']],
  [21, ['الانبياء', 'الأنبياء', 'anbiya', 'al anbiya']],
  [22, ['الحج', 'hajj', 'al hajj']],
  [23, ['المومنون', 'المؤمنون', 'muminun', 'al muminun']],
  [24, ['النور', 'nur', 'an nur']],
  [25, ['الفرقان', 'furqan', 'al furqan']],
  [26, ['الشعراء', 'shuara', 'ash shuara']],
  [27, ['النمل', 'naml', 'an naml']],
  [28, ['القصص', 'qasas', 'al qasas']],
  [29, ['العنكبوت', 'ankabut', 'al ankabut']],
  [30, ['الروم', 'rum', 'ar rum']],
  [31, ['لقمان', 'luqman', 'lokman']],
  [32, ['السجدة', 'sajdah', 'as sajdah']],
  [33, ['الاحزاب', 'الأحزاب', 'ahzab', 'al ahzab']],
  [34, ['سبا', 'سبأ', 'saba']],
  [35, ['فاطر', 'fatir']],
  [36, ['يس', 'yasin', 'yaseen']],
  [37, ['الصافات', 'safat', 'as safat']],
  [38, ['ص', 'sad']],
  [39, ['الزمر', 'zumar', 'az zumar']],
  [40, ['غافر', 'ghafir']],
  [41, ['فصلت', 'fusilat']],
  [42, ['الشوري', 'الشورى', 'shura', 'ash shura']],
  [43, ['الزخرف', 'zukhruf']],
  [44, ['الدخان', 'dukhan', 'ad dukhan']],
  [45, ['الجاثيه', 'الجاثية', 'jathiya', 'al jathiya']],
  [46, ['الأحقاف', 'ahqaf', 'al ahqaf']],
  [47, ['محمد', 'muhammad']],
  [48, ['الفتح', 'fath', 'al fath']],
  [49, ['الحجرات', 'hujurat', 'al hujurat']],
  [50, ['ق', 'qaf']],
  [51, ['الذاريات', 'dhariyat', 'adh dhariyat']],
  [52, ['الطور', 'tur', 'at tur']],
  [53, ['النجم', 'najm', 'an najm']],
  [54, ['القمر', 'qamar', 'al qamar']],
  [55, ['الرحمن', 'rahman', 'ar rahman']],
  [56, ['الواقعه', 'الواقعة', 'waqiah', 'al waqiah']],
  [57, ['الحديد', 'hadid', 'al hadid']],
  [58, ['المجادله', 'المجادلة', 'mujadilah', 'al mujadilah']],
  [59, ['الحشر', 'hashr', 'al hashra']],
  [60, ['الممتحنه', 'الممتحنة', 'mumtahanah']],
  [61, ['الصف', 'saff', 'as saff']],
  [62, ['الجمعه', 'الجمعة', 'jumuah', 'al jumuah']],
  [63, ['المنافقون', 'munafiqun', 'al munafiqun']],
  [64, ['التغابن', 'taghabun']],
  [65, ['الطلاق', 'talaq', 'at talaq']],
  [66, ['التحريم', 'tahrim', 'at tahrim']],
  [67, ['الملك', 'mulk', 'al mulk']],
  [68, ['القلم', 'qalam', 'al qalam']],
  [69, ['الحاقه', 'الحاقة', 'haqqah', 'al haqqah']],
  [70, ['المعارج', 'maarij']],
  [71, ['نوح', 'nuh', 'noah']],
  [72, ['الجن', 'jinn', 'al jinn']],
  [73, ['المزمل', 'muzammil']],
  [74, ['المدثر', 'mudathir']],
  [75, ['القيامه', 'القيامة', 'qiyamah']],
  [76, ['الانسان', 'الإنسان', 'insan', 'al insan']],
  [77, ['المرسلات', 'mursalat']],
  [78, ['النبأ', 'naba', 'an naba']],
  [79, ['النازعات', 'naziat', 'an naziat']],
  [80, ['عبس', 'abasa']],
  [81, ['التكوير', 'takwir']],
  [82, ['الانفطار', 'الإنفطار', 'infitar']],
  [83, ['المطففين', 'mutaffifin']],
  [84, ['الانشقاق', 'الإنشقاق', 'inshiqaq']],
  [85, ['البروج', 'buruj']],
  [86, ['الطارق', 'tariq', 'at tariq']],
  [87, ['الاعلى', 'الأعلى', 'ala', 'al ala']],
  [88, ['الغاشيه', 'الغاشية', 'ghashiyah']],
  [89, ['الفجر', 'fajr', 'al fajr']],
  [90, ['البلد', 'balad', 'al balad']],
  [91, ['الشمس', 'shams', 'ash shams']],
  [92, ['الليل', 'layl', 'al layl']],
  [93, ['الضحى', 'duha', 'ad duha']],
  [94, ['الشرح', 'sharh', 'ash sharh']],
  [95, ['التين', 'التين', 'attin', 'tin', 'at tin', 'at-tin']],
  [96, ['العلق', 'alaq', 'al alaq']],
  [97, ['القدر', 'qadr', 'al qadr']],
  [98, ['البينه', 'البينة', 'bayyinah', 'al bayyinah']],
  [99, ['الزلزله', 'الزلزلة', 'zalzalah']],
  [100, ['العاديات', 'adiyat', 'al adiyat']],
  [101, ['القارعه', 'القارعة', 'qariah', 'al qariah']],
  [102, ['التكاثر', 'takathur']],
  [103, ['العصر', 'asr', 'al asr']],
  [104, ['الهمزه', 'الهمزة', 'humazah']],
  [105, ['الفيل', 'fil', 'al fil']],
  [106, ['قريش', 'quraysh']],
  [107, ['الماعون', 'maun', 'al maun']],
  [108, ['الكوثر', 'kawthar', 'al kawthar']],
  [109, ['الكافرون', 'kafirun', 'al kafirun']],
  [110, ['النصر', 'nasr', 'an nasr']],
  [111, ['المسد', 'masad', 'al masad']],
  [112, ['الاخلاص', 'الإخلاص', 'ikhlas', 'al ikhlas']],
  [113, ['الفلق', 'falaq', 'al falaq']],
  [114, ['الناس', 'nas', 'an nas']]
]);

const reciterAliasesByCode = new Map([
  ['mahmoud-husary', ['الحصري', 'محمود خليل الحصري', 'husary', 'hussary', 'hussari']],
  ['abdulbasit-abdulsamad', ['عبد الباسط عبد الصمد', 'عبدالباسط', 'abdul basit', 'abdulbasit', 'abdulbaset']],
  ['mahmoud-banna', ['محمود علي البنا', 'محمود البنا', 'mahmoud ali al banna', 'mahmoud banna', 'el banna']],
  ['saad-ghamdi', ['سعد الغامدي', 'saad al ghamdi', 'saad ghamdi']],
  ['mishary-alafasy', ['مشاري راشد العفاسي', 'مشاري العفاسي', 'mishary', 'alafasy', 'al afasy']],
  ['yasser-dosari', ['ياسر الدوسري', 'yasser al dosari', 'yasser dosari', 'yasser aldosari']]
]);

const styleAliases = [
  { value: 'murattal', aliases: ['murattal', 'murattil', 'مرتل', 'ترتيل'] },
  { value: 'mujawwad', aliases: ['mujawwad', 'mujawad', 'tajweed', 'مجود', 'تجويد'] },
  { value: 'tadabbur', aliases: ['tadabbur', 'تدبر'] },
  { value: 'hazin', aliases: ['hazin', 'sad', 'حزين'] }
];

const riwayahAliases = [
  { value: 'hafs', aliases: ['hafs', 'hafs an asim', 'حفص', 'حفص عن عاصم'] },
  { value: 'warsh', aliases: ['warsh', 'ورش'] },
  { value: 'qaloon', aliases: ['qaloon', 'qalun', 'قالون'] },
  { value: 'shuba', aliases: ['shuba', 'shu bah', 'شعبة'] },
  { value: 'duri', aliases: ['duri', 'الدوري', 'دوري'] }
];

function containsPhrase(text, phrase) {
  const normalizedText = ` ${normalizeText(text)} `;
  const normalizedPhrase = normalizeText(phrase);
  return normalizedPhrase.length <= 2
    ? normalizedText.includes(` ${normalizedPhrase} `)
    : normalizedText.includes(` ${normalizedPhrase} `);
}

function findSurahNumber(query) {
  const normalized = normalizeText(query);
  const explicit = /(?:surah|sura|surat|chapter|سوره|سورة)\s*([0-9]{1,3})/.exec(normalized);
  if (explicit) {
    const number = Number(explicit[1]);
    return number >= 1 && number <= 114 ? number : null;
  }
  let best = null;
  for (const [number, aliases] of surahSearchAliases) {
    for (const alias of aliases) {
      if (containsPhrase(normalized, alias) &&
          (!best || normalizeText(alias).length > best.length)) {
        best = { number, length: normalizeText(alias).length };
      }
    }
  }
  return best?.number ?? null;
}

function parseSectionQuery(normalized) {
  const juz = /(?:juz|part|الجزء|جزء)\s*([0-9]{1,2})/.exec(normalized);
  const hizb = /(?:hizb|حزب)\s*([0-9]{1,2})/.exec(normalized);
  const thulth = /(?:thulth|third|الثلث)\s*([1-3]|الاول|الاولى|الاوسط|الثاني|الثانيه|الاخير|الثالث|الثالثه)?/.exec(normalized);
  let thulthNumber = thulth?.[1] ? Number(thulth[1]) : null;
  if (thulth && !thulthNumber) {
    if (/الاول/.test(thulth[1])) thulthNumber = 1;
    else if (/الاوسط|الثاني/.test(thulth[1])) thulthNumber = 2;
    else if (/الاخير|الثالث/.test(thulth[1])) thulthNumber = 3;
  }
  return {
    juz: juz ? Number(juz[1]) : null,
    hizb: hizb ? Number(hizb[1]) : null,
    thulth: thulthNumber
  };
}

export function parseSearchQuery(query) {
  const normalized = normalizeText(query);
  const surahNumber = findSurahNumber(normalized);
  const section = parseSectionQuery(normalized);
  const style = styleAliases.find((item) =>
    item.aliases.some((alias) => containsPhrase(normalized, alias))
  )?.value || null;
  const riwayah = riwayahAliases.find((item) =>
    item.aliases.some((alias) => containsPhrase(normalized, alias))
  )?.value || null;
  const ignored = new Set([...queryStopWords].map(normalizeText));
  for (const token of ['juz', 'part', 'hizb', 'thulth', 'third', 'الجزء', 'جزء', 'حزب', 'الثلث']) {
    ignored.add(normalizeText(token));
  }
  for (const alias of [
    ...(surahNumber ? [surahSearchAliases.get(surahNumber) || []] : []),
    ...(style ? [styleAliases.find((item) => item.value === style)?.aliases || []] : []),
    ...(riwayah ? [riwayahAliases.find((item) => item.value === riwayah)?.aliases || []] : [])
  ].flat()) {
    for (const token of normalizeText(alias).split(/\s+/)) ignored.add(token);
  }
  const reciterTerms = normalized.split(/\s+/).filter((token) =>
    token.length >= 2 &&
    !ignored.has(token) &&
    !/^\d+$/.test(token)
  );
  return {
    normalized,
    surahNumber,
    juz: section.juz,
    hizb: section.hizb,
    thulth: section.thulth,
    style,
    riwayah,
    reciterTerms
  };
}

function reciterMatchScore(profile, recitation) {
  if (!profile.reciterTerms.length) return 0;
  const code = String(recitation.reciter?.code || recitation.code || '')
    .split('/')[0]
    .toLowerCase();
  const haystacks = [
    recitation.reciter?.name,
    code,
    ...(reciterAliasesByCode.get(code) || [])
  ];
  const normalizedHaystacks = haystacks.map(normalizeText);
  const compactHaystacks = haystacks.map(compactText);
  const matched = profile.reciterTerms.filter((term) => {
    const compact = compactText(term);
    return normalizedHaystacks.some((value) => value.split(/\s+/).includes(term)) ||
      compactHaystacks.some((value) => value.includes(compact));
  });
  const ratio = matched.length / profile.reciterTerms.length;
  return ratio >= 0.6 ? Math.round(ratio * 100) : 0;
}

function valueMatchesAliases(value, aliases) {
  return aliases.some((alias) => containsPhrase(value, alias));
}

function rangeContains(range, number) {
  return Number.isFinite(range?.start) && Number.isFinite(range?.end) &&
    range.start <= number && range.end >= number;
}

function surahNumberFromRecord(surah) {
  if (!surah) return null;
  const number = Number(surah?.number);
  if (Number.isInteger(number) && number >= 1 && number <= 114) return number;
  for (const [candidate, aliases] of surahSearchAliases) {
    const names = aliases.map(normalizeText);
    if ([surah.name, surah.code].filter(Boolean).some((value) =>
      names.includes(normalizeText(value))
    )) return candidate;
  }
  return null;
}

function isGenericCompilation(recitation) {
  const text = normalizeText(`${recitation.reciter?.name || ''} ${recitation.title || ''}`);
  return /(?:تلاوات (?:متنوعه|نادره)|نوادر|various recitations|rare recitations|compilation|collection)/.test(text);
}

export function matchesQuery(recitation, surah, query) {
  if (!query) return true;
  const profile = parseSearchQuery(query);
  return matchesRecitationProfile(recitation, profile) !== null &&
    matchesSurahProfile(surah, profile);
}

function matchesRecitationProfile(recitation, profile) {
  if (!profile.normalized) return 0;
  const reciterScore = reciterMatchScore(profile, recitation);
  if (profile.reciterTerms.length && !reciterScore) return null;
  if (profile.style && !valueMatchesAliases(recitation.style, styleAliases.find((item) =>
    item.value === profile.style
  ).aliases)) return null;
  if (profile.riwayah && !valueMatchesAliases(
    (recitation.riwayahs || []).map((item) => `${item.name || ''} ${item.code || ''} ${item.qiraah || ''}`).join(' '),
    riwayahAliases.find((item) => item.value === profile.riwayah).aliases
  )) return null;
  return reciterScore;
}

function matchesSurahProfile(surah, profile) {
  if (!profile.normalized) return true;
  const surahNumber = surahNumberFromRecord(surah);
  if (profile.surahNumber && profile.surahNumber !== surahNumber) return false;
  if (profile.juz && !rangeContains(surah?.juzs, profile.juz)) return false;
  if (profile.hizb && !rangeContains(surah?.hizbs, profile.hizb)) return false;
  if (profile.thulth) {
    const range = profile.thulth === 1 ? [1, 10]
      : profile.thulth === 2 ? [11, 20]
        : [21, 30];
    if (
      !Number.isFinite(surah?.juzs?.start) ||
      !Number.isFinite(surah?.juzs?.end) ||
      surah.juzs.end < range[0] ||
      surah.juzs.start > range[1]
    ) return false;
  }
  return Boolean(
    profile.surahNumber ||
    profile.juz ||
    profile.hizb ||
    profile.thulth ||
    profile.style ||
    profile.riwayah ||
    profile.reciterTerms.length
  );
}

function isValidRecitationCode(code) {
  return /^[a-z0-9-]+\/r[0-9]+$/i.test(String(code || ''));
}

export function parseTrackId(id) {
  try {
    const decoded = decodeURIComponent(String(id));
    const match = /^(.+):([0-9]{1,3})$/.exec(decoded);
    if (!match) return null;
    const surah = Number(match[2]);
    if (surah < 1 || surah > 114 || !isValidRecitationCode(match[1])) return null;
    return { code: match[1], surah };
  } catch {
    return null;
  }
}

function candidateRank(profile, recitation, surah, reciterScore = reciterMatchScore(profile, recitation)) {
  return (profile.surahNumber ? 1000 : 0) +
    reciterScore * 10 +
    (profile.style ? 100 : 0) +
    (profile.riwayah ? 100 : 0) +
    (profile.juz || profile.hizb || profile.thulth ? 100 : 0) +
    (Number.isFinite(surah?.ayah_count) ? 5 : 0) -
    (isGenericCompilation(recitation) ? 500 : 0);
}

function recitationGroup(recitation) {
  return String(recitation.reciter?.code || recitation.code || '')
    .replace(/\/r\d+$/i, '')
    .toLowerCase();
}

async function hydrateTrackMetadata(candidates, quality, locale, env, context) {
  await Promise.all(candidates.map(async (candidate) => {
    const { track, recitation, surah } = candidate;
    try {
      const document = await fetchMp3Quran(
        `/recitations/${recitation.code}/surahs/${surah.number}`,
        locale,
        env,
        context
      );
      const data = document?.data;
      const selection = selectAudioTier(data?.files, quality);
      if (!data || !selection) {
        candidate.available = false;
        return;
      }
      const duration = durationSecondsFromMs(data.duration_ms) || null;
      track.duration = duration;
      track.durationSec = duration;
      track.format = selection.format;
      track.audioQuality = audioQuality(selection);
      track.bitrateKbps = selection.bitrateKbps;
      track.sizeBytes = selection.sizeBytes;
      track.sha256 = selection.sha256;
      track.availableQualities = availableAudioTiers(data.files);
      track.timings = Array.isArray(data.timings) ? data.timings : [];
      track.codec = selection.codec;
      track.mimeType = selection.mimeType;
      candidate.duration = duration;
      candidate.rank += duration ? 10 : 0;
    } catch (error) {
      if (error.status === 404) {
        candidate.available = false;
        return;
      }
      console.warn(JSON.stringify({
        event: 'track_metadata_lookup_failed',
        status: error.status || null,
        error: error.name || 'unknown'
      }));
    }
  }));
}

async function computeSearchResults(request, env, context = {}) {
  const url = new URL(request.url);
  const locale = url.searchParams.get('locale') === 'en' ? 'en' : 'ar';
  const query = (url.searchParams.get('q') || '').trim();
  const quality = url.searchParams.get('quality') || 'original';
  const profile = parseSearchQuery(query);
  const expectedDuration = Number(
    url.searchParams.get('durationSec') || url.searchParams.get('duration')
  );
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') || 50) || 50));
  const all = url.searchParams.get('all') === 'true';
  const offset = decodeCursor(url.searchParams.get('cursor') || '');

  const [surahsDocument, recitationsDocument] = await Promise.all([
    fetchCatalogue('/surahs', locale, env, context),
    fetchCatalogue('/recitations', locale, env, context)
  ]);
  const surahs = Array.isArray(surahsDocument?.data) ? surahsDocument.data : [];
  const surahByNumber = new Map(surahs.map((surah) => [Number(surah.number), surah]));
  const recitations = Array.isArray(recitationsDocument?.data) ? recitationsDocument.data : [];
  const candidates = [];
  const seenTrackIds = new Set();
  for (const recitation of recitations) {
    if (!isValidRecitationCode(recitation.code)) continue;
    const reciterScore = matchesRecitationProfile(recitation, profile);
    if (reciterScore === null) continue;
    for (const rawSurahNumber of recitation.coverage?.surahs || []) {
      const surahNumber = Number(rawSurahNumber);
      const surah = surahByNumber.get(surahNumber);
      if (!matchesSurahProfile(surah, profile)) continue;
      const id = `${recitation.code}:${surahNumber}`;
      if (seenTrackIds.has(id)) continue;
      const preview = selectAudioTier(recitation.audio?.files, quality);
      if (quality.toLowerCase() === 'lossless' && !preview) continue;
      seenTrackIds.add(id);
      const collection = collectionVariants(recitation)[0];
      candidates.push({
        recitation,
        surah: surah || { number: surahNumber, name: `Surah ${surahNumber}` },
        duration: null,
        rank: candidateRank(profile, recitation, surah, reciterScore),
        available: true,
        track: {
          id,
          type: 'track',
          title: surah?.name || `Surah ${surahNumber}`,
          artist: recitation.reciter?.name || recitation.code,
          artistId: reciterCodeOf(recitation),
          album: albumLabel(recitation),
          albumId: collection?.id || null,
          duration: null,
          durationSec: null,
          format: preview?.format || 'unknown',
          audioQuality: preview ? audioQuality(preview) : 'original',
          bitrateKbps: preview?.bitrateKbps ?? null,
          sizeBytes: preview?.sizeBytes ?? null,
          sha256: preview?.sha256 ?? null,
          availableQualities: availableAudioTiers(recitation.audio?.files),
          timings: recitation.has_ayah_timings ? ['ayah'] : [],
          tariq: recitation.tariq || null,
          wajh: recitation.wajh || null,
          occasion: recitation.occasion || null,
          recordedYear: Number(recitation.recorded_year) || null,
          place: [recitation.place_city, recitation.place_country].filter(Boolean).join(', ') || null,
          codec: preview?.codec ?? null,
          mimeType: preview?.mimeType ?? null,
          streamURL: mediaUrlForTrack(recitation, surahNumber, preview),
          artworkURL: artworkUrl(url.origin, recitation, surah || { number: surahNumber }),
          ayahCount: Number.isFinite(surah?.ayah_count) ? surah.ayah_count : null,
          revelationType: ['makki', 'madani'].includes(surah?.revelation)
            ? surah.revelation
            : null,
          juzs: surah?.juzs || null,
          hizbs: surah?.hizbs || null
        }
      });
    }
  }

  const targetedReciterSurah = Boolean(profile.surahNumber && profile.reciterTerms.length);
  const expectedDurationAvailable = Number.isFinite(expectedDuration) && expectedDuration > 0;
  const compareCandidates = (left, right) => {
    const scoreDifference = right.rank - left.rank;
    if (scoreDifference) return scoreDifference;
    if (expectedDurationAvailable) {
      const leftDifference = left.duration === null ? Infinity : Math.abs(left.duration - expectedDuration);
      const rightDifference = right.duration === null ? Infinity : Math.abs(right.duration - expectedDuration);
      if (leftDifference !== rightDifference) return leftDifference - rightDifference;
    }
    if ((left.duration === null) !== (right.duration === null)) {
      return left.duration === null ? 1 : -1;
    }
    return left.recitation.code.localeCompare(right.recitation.code);
  };
  candidates.sort(compareCandidates);
  const detailCount = targetedReciterSurah ? Math.min(candidates.length, 3) : 0;
  await hydrateTrackMetadata(candidates.slice(0, detailCount), quality, locale, env, context);
  let usable = candidates.filter((candidate) => candidate.available);
  usable.sort(compareCandidates);

  if (targetedReciterSurah && !profile.style && !profile.riwayah) {
    const bestByReciterAndSurah = new Map();
    for (const candidate of usable) {
      const key = `${recitationGroup(candidate.recitation)}:${candidate.surah.number}`;
      if (!bestByReciterAndSurah.has(key)) bestByReciterAndSurah.set(key, candidate);
    }
    usable = [...bestByReciterAndSurah.values()];
  }

  const page = all ? usable : usable.slice(offset, offset + limit);
  const nextOffset = offset + page.length;
  const nextParams = new URLSearchParams();
  for (const key of ['q', 'locale', 'limit', 'quality', 'durationSec', 'duration']) {
    const value = url.searchParams.get(key);
    if (value !== null) nextParams.set(key, value);
  }
  if (!url.searchParams.has('locale')) nextParams.set('locale', locale);
  if (!url.searchParams.has('limit')) nextParams.set('limit', String(limit));
  if (!url.searchParams.has('quality')) nextParams.set('quality', quality);
  const links = !all && nextOffset < usable.length
    ? { next: `${url.pathname}?${nextParams.toString()}&cursor=${encodeCursor(nextOffset)}` }
    : {};

  const collections = searchCollections(page, url.origin, query);
  return {
    tracks: page.map(({ track }) => track),
    ...collections,
    ...(Object.keys(links).length ? { links } : {})
  };
}

async function normalizedSearchCacheKey(request) {
  const url = new URL(request.url);
  const profile = parseSearchQuery(url.searchParams.get('q') || '');
  const normalized = JSON.stringify({
    origin: url.origin,
    q: profile.normalized,
    locale: url.searchParams.get('locale') === 'en' ? 'en' : 'ar',
    quality: (url.searchParams.get('quality') || 'original').toLowerCase(),
    limit: url.searchParams.get('limit') || '50',
    all: url.searchParams.get('all') === 'true',
    cursor: decodeCursor(url.searchParams.get('cursor') || ''),
    duration: url.searchParams.get('durationSec') || url.searchParams.get('duration') || ''
  });
  return {
    key: normalized,
    redisKey: await hashedCacheKey('search-v2', normalized),
    queryNorm: profile.normalized
  };
}

function searchResponse(result, cacheState, startedAt, metrics) {
  const headers = {
    'x-cache': cacheState,
    'x-response-time': `${Date.now() - startedAt}ms`
  };
  if (metrics.retryAfter) headers['retry-after'] = metrics.retryAfter;
  return json(result, 200, headers);
}

export async function searchTracks(request, env = process.env, metrics = {}) {
  const startedAt = Date.now();
  metrics.upstreamMs = 0;
  metrics.upstreamIntervals = [];
  metrics.upstreamFailure = false;
  metrics.cacheHit = false;
  metrics.cacheStale = false;
  delete metrics.retryAfter;
  const { key, redisKey, queryNorm } = await normalizedSearchCacheKey(request);
  metrics.queryNorm = queryNorm.slice(0, 160);
  const cached = await readCache(searchResultCache, key, redisKey, env);
  if (cached?.state === 'HIT') {
    metrics.cacheHit = true;
    return searchResponse(cached.entry.value, 'HIT', startedAt, metrics);
  }
  if (cached?.state === 'STALE') {
    metrics.cacheHit = true;
    metrics.cacheStale = true;
    const activeCooldown = [...upstreamCooldowns.values()]
      .find((cooldown) => cooldown.until > Date.now());
    if (activeCooldown) {
      metrics.retryAfter = String(Math.max(
        1,
        Math.ceil((activeCooldown.until - Date.now()) / 1000)
      ));
    }
    scheduleBackgroundRefresh(`search:${redisKey}`, async () => {
      const refreshMetrics = { upstreamMs: 0, cacheStale: false };
      const value = await computeSearchResults(request, env, {
        deadlineMs: Date.now() + UPSTREAM_TIMEOUT_MS,
        forceRefresh: true,
        metrics: refreshMetrics
      });
      if (value.tracks.length && !refreshMetrics.cacheStale && !refreshMetrics.upstreamFailure) {
        const refreshedAt = Date.now();
        await writeCache(searchResultCache, key, redisKey, {
          value,
          expiresAt: refreshedAt + SEARCH_CACHE_MS,
          staleUntil: refreshedAt + SEARCH_STALE_MS
        }, env);
      }
    });
    return searchResponse(cached.entry.value, 'STALE', startedAt, metrics);
  }

  const value = await computeSearchResults(request, env, {
    deadlineMs: Date.now() + UPSTREAM_TIMEOUT_MS,
    metrics
  });
  if (value.tracks.length && !metrics.cacheStale && !metrics.upstreamFailure) {
    const storedAt = Date.now();
    await writeCache(searchResultCache, key, redisKey, {
      value,
      expiresAt: storedAt + SEARCH_CACHE_MS,
      staleUntil: storedAt + SEARCH_STALE_MS
    }, env);
  }
  return searchResponse(value, 'MISS', startedAt, metrics);
}

async function stream(request, env, metrics) {
  const url = new URL(request.url);
  const encodedId = url.pathname.slice(url.pathname.indexOf('/stream/') + '/stream/'.length);
  const parsed = parseTrackId(encodedId);
  if (!parsed) return json({ error: 'invalid_track_id' }, 404);

  let document;
  try {
    document = await fetchMp3Quran(
      `/recitations/${parsed.code}/surahs/${parsed.surah}`,
      'ar',
      env,
      metrics
    );
  } catch (error) {
    if (error.status === 404) return json({ error: 'not_found' }, 404);
    if (error.status === 429 || error.status >= 500) {
      return json(
        { error: 'upstream_unavailable', message: 'MP3Quran is temporarily unavailable' },
        error.status,
        error.retryAfter ? { 'retry-after': error.retryAfter } : {}
      );
    }
    throw error;
  }

  const data = document?.data;
  if (!data?.files) return json({ error: 'not_found' }, 404);
  const selection = selectAudioTier(data.files, url.searchParams.get('quality') || 'original');
  if (!selection) return json({ error: 'not_found' }, 404);
  const format = selection.format;
  const container = format === 'opus' ? 'ogg' : format;

  return json({
    url: selection.url,
    format,
    quality: selection.tier,
    audioQuality: audioQuality(selection),
    codec: selection.codec,
    container,
    mimeType: selection.mimeType,
    manifest: 'none',
    encrypted: false,
    bitrate: selection.bitrateKbps,
    sizeBytes: selection.sizeBytes,
    sha256: selection.sha256,
    availableQualities: availableAudioTiers(data.files),
    timings: Array.isArray(data.timings) ? data.timings : [],
    sampleRate: Number.isFinite(selection.entry?.sample_rate) ? selection.entry.sample_rate : null,
    bitDepth: Number.isFinite(selection.entry?.bit_depth) ? selection.entry.bit_depth : null
  });
}

export async function fetchRecitationTimings(request, env = process.env, metrics = {}) {
  metrics.upstreamMs = 0;
  metrics.cacheHit = false;
  const url = new URL(request.url);
  const encodedId = url.pathname.slice('/timings/'.length);
  const parsed = parseTrackId(encodedId);
  if (!parsed) return json({ error: 'invalid_track_id' }, 404);
  const level = String(url.searchParams.get('level') || 'ayah').toLowerCase();
  if (!['ayah', 'word', 'letter', 'phoneme'].includes(level)) {
    return json({ error: 'invalid_timing_level' }, 400);
  }

  const allowedIncludes = {
    ayah: new Set(['text']),
    word: new Set(['alignment', 'audio', 'summary', 'segments', 'held_too_long', 'prologue', 'pieces', 'text']),
    letter: new Set(['alignment', 'audio', 'summary', 'segments']),
    phoneme: new Set(['alignment', 'audio', 'summary', 'segments'])
  };
  const params = new URLSearchParams();
  const ayah = url.searchParams.get('ayah');
  if (ayah !== null) {
    const match = /^(0|[1-9]\d*)(?:-(0|[1-9]\d*))?$/.exec(ayah);
    if (!match || Number(match[1]) > 286 ||
        (match[2] && (Number(match[2]) > 286 || Number(match[2]) < Number(match[1])))) {
      return json({ error: 'invalid_ayah_range' }, 400);
    }
    params.set('ayah', ayah);
  }
  for (const key of ['from_ms', 'to_ms', 'at_ms']) {
    const value = url.searchParams.get(key);
    if (value === null) continue;
    if (!/^(0|[1-9]\d*)$/.test(value) || !Number.isSafeInteger(Number(value))) {
      return json({ error: `invalid_${key}` }, 400);
    }
    params.set(key, value);
  }
  const fromMs = Number(params.get('from_ms'));
  const toMs = Number(params.get('to_ms'));
  if (params.has('from_ms') && params.has('to_ms') && toMs <= fromMs) {
    return json({ error: 'invalid_time_window' }, 400);
  }
  const view = url.searchParams.get('view');
  if (view !== null) {
    if (level === 'ayah' || !['playback', 'positions'].includes(view)) {
      return json({ error: 'invalid_timing_view' }, 400);
    }
    params.set('view', view);
  }
  const includes = [...new Set(url.searchParams.getAll('include')
    .flatMap((value) => value.split(',').map((item) => item.trim()).filter(Boolean)))];
  if (includes.some((item) => !allowedIncludes[level].has(item))) {
    return json({ error: 'invalid_timing_include' }, 400);
  }
  if (includes.length) params.set('include', includes.join(','));
  const estimate = url.searchParams.get('estimate');
  if (estimate !== null) {
    if (level !== 'word' || !['true', 'false'].includes(estimate)) {
      return json({ error: 'invalid_estimate' }, 400);
    }
    params.set('estimate', estimate);
  }

  const path = `/recitations/${parsed.code}/surahs/${parsed.surah}/${level}-timings`;
  const upstreamPath = params.size ? `${path}?${params}` : path;
  const document = await fetchMp3Quran(upstreamPath, 'ar', env, metrics);
  return json(document, 200, {
    'cache-control': 'private, no-store',
    'x-cache': metrics.cacheHit ? 'HIT' : 'MISS'
  });
}

export async function handleRequest(request, env = process.env) {
  const url = new URL(request.url);
  const requestId = request.headers.get('x-vercel-id') ||
    request.headers.get('x-request-id') ||
    crypto.randomUUID();
  const startedAt = Date.now();
  console.log(JSON.stringify({
    event: 'addon_request',
    requestId,
    method: request.method,
    path: url.pathname
  }));

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (url.pathname === '/') {
    return html(landingHtml());
  }

  if (url.pathname === '/api/stats' && request.method === 'GET') {
    const statsStartedAt = Date.now();
    const stats = await getStats(env);
    return json(
      {
        ...stats,
        privacy: {
          ipAndUa: 'Never stored raw'
        }
      },
      200,
      {
        'cache-control': 'no-store',
        'x-response-time': `${Date.now() - statsStartedAt}ms`,
        'x-cache': stats.store === 'redis' ? 'HIT' : 'MISS'
      }
    );
  }

  if (url.pathname === '/api/status' && request.method === 'GET') {
    const mp3quran = await getMp3QuranStatus();
    return json(
      { checkedAt: mp3quran.checkedAt, mp3quran },
      200,
      { 'cache-control': 'no-store' }
    );
  }

  if (url.pathname === '/api/stats/copy' && request.method === 'POST') {
    await recordCopyClick(env);
    return json({ ok: true, copyClicks: (await getStats(env)).copyClicks }, 200, {
      'cache-control': 'no-store'
    });
  }

  if (url.pathname.endsWith('/manifest.json') && request.method === 'GET') {
    const response = await handleManifestRequest(request, env);
    console.log(JSON.stringify({
      event: 'addon_response',
      requestId,
      path: url.pathname,
      status: response.status
    }));
    return response;
  }

  if (url.pathname.startsWith('/artwork/') && request.method === 'GET') {
    return artworkResponse(request);
  }

  const denied = await bitchord.guard(request);
  if (denied) {
    const resultHeader = denied.headers.get('www-authenticate') || '';
    const codeMatch = /error="([^"]+)"/.exec(resultHeader);
    console.warn(JSON.stringify({
      event: 'bitchord_rejection',
      requestId,
      path: url.pathname,
      status: denied.status,
      code: codeMatch?.[1] || 'unknown',
      authOutcome: 'rejected'
    }));
    return denied;
  }

  if (url.pathname === '/search') {
    const metrics = { upstreamMs: 0, cacheHit: false };
    let response;
    try {
      response = await searchTracks(request, env, metrics);
      const body = await response.clone().json();
      console.log(JSON.stringify({
        event: 'addon_search',
        requestId,
        status: response.status,
        queryNorm: metrics.queryNorm,
        resultCount: Array.isArray(body.tracks) ? body.tracks.length : 0,
        totalMs: Date.now() - startedAt,
        upstreamMs: metrics.upstreamMs,
        cacheHit: metrics.cacheHit,
        authOutcome: 'verified'
      }));
      return response;
    } catch (error) {
      const status = error.status === 429 || error.status >= 500 ? error.status : 502;
      console.error(JSON.stringify({
        event: 'addon_search_failed',
        requestId,
        status,
        totalMs: Date.now() - startedAt,
        upstreamMs: metrics.upstreamMs,
        cacheHit: metrics.cacheHit,
        queryNorm: metrics.queryNorm || '',
        authOutcome: 'verified',
        error: error.name || 'unknown'
      }));
      return json(
        { error: status === 429 || status >= 500 ? 'upstream_unavailable' : 'upstream_error' },
        status,
        {
          'x-response-time': `${Date.now() - startedAt}ms`,
          'x-cache': metrics.cacheStale ? 'STALE' : 'MISS',
          ...(error.retryAfter ? { 'retry-after': error.retryAfter } : {})
        }
      );
    }
  }

  if (/^\/(?:catalog|album|artist|playlist)\/[^/]+$/.test(url.pathname)) {
    if (request.method !== 'GET') {
      return json({ error: 'method_not_allowed' }, 405, { allow: 'GET, OPTIONS' });
    }
    try {
      return await collectionRequest(request, env);
    } catch (error) {
      const status = error.status === 429 || error.status >= 500 ? error.status : 502;
      console.error(JSON.stringify({
        event: 'collection_request_failed',
        requestId,
        path: url.pathname,
        status,
        totalMs: Date.now() - startedAt,
        authOutcome: 'verified',
        error: error.name || 'unknown'
      }));
      return json(
        { error: status === 429 || status >= 500 ? 'upstream_unavailable' : 'upstream_error' },
        status,
        {
          'cache-control': 'private, no-store',
          ...(error.retryAfter ? { 'retry-after': error.retryAfter } : {}),
          'x-response-time': `${Date.now() - startedAt}ms`
        }
      );
    }
  }

  if (url.pathname.startsWith('/timings/')) {
    if (request.method !== 'GET') {
      return json({ error: 'method_not_allowed' }, 405, { allow: 'GET, OPTIONS' });
    }
    const metrics = { upstreamMs: 0, cacheHit: false };
    let response;
    try {
      response = await fetchRecitationTimings(request, env, metrics);
    } catch (error) {
      const status = error.status === 404
        ? 404
        : error.status === 429 || error.status >= 500 ? error.status : 502;
      console.error(JSON.stringify({
        event: 'timing_lookup_failed',
        requestId,
        path: url.pathname,
        status,
        totalMs: Date.now() - startedAt,
        upstreamMs: metrics.upstreamMs,
        cacheHit: metrics.cacheHit,
        authOutcome: 'verified',
        error: error.name || 'unknown'
      }));
      response = json(
        {
          error: status === 404
            ? 'not_found'
            : status === 429 || status >= 500 ? 'upstream_unavailable' : 'upstream_error'
        },
        status,
        {
          ...(error.retryAfter ? { 'retry-after': error.retryAfter } : {}),
          'x-cache': metrics.cacheHit ? 'HIT' : 'MISS'
        }
      );
    }
    console.log(JSON.stringify({
      event: 'addon_timings',
      requestId,
      status: response.status,
      level: new URL(request.url).searchParams.get('level') || 'ayah',
      totalMs: Date.now() - startedAt,
      upstreamMs: metrics.upstreamMs,
      cacheHit: metrics.cacheHit,
      authOutcome: 'verified'
    }));
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: new Headers([
        ...response.headers,
        ['x-response-time', `${Date.now() - startedAt}ms`],
        ['x-cache', response.headers.get('x-cache') || (metrics.cacheHit ? 'HIT' : 'MISS')]
      ])
    });
  }

  if (url.pathname.startsWith('/stream/')) {
    const metrics = { upstreamMs: 0, cacheHit: false };
    let response;
    try {
      response = await stream(request, env, metrics);
    } catch (error) {
      console.error(JSON.stringify({
        event: 'stream_lookup_failed',
        requestId,
        status: error.status || null,
        totalMs: Date.now() - startedAt,
        upstreamMs: metrics.upstreamMs,
        cacheHit: metrics.cacheHit,
        authOutcome: 'verified'
      }));
      const status = error.status === 429 || error.status >= 500 ? error.status : 502;
      response = json({ error: status === 429 || status >= 500 ? 'upstream_unavailable' : 'upstream_error' }, status, {
        ...(error.retryAfter ? { 'retry-after': error.retryAfter } : {})
      });
    }
    const body = await response.clone().json();
    console.log(JSON.stringify({
      event: 'addon_stream',
      requestId,
      status: response.status,
      trackId: url.pathname.slice('/stream/'.length),
      quality: body.quality || null,
      totalMs: Date.now() - startedAt,
      upstreamMs: metrics.upstreamMs,
      cacheHit: metrics.cacheHit,
      authOutcome: 'verified'
    }));
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: new Headers([
        ...response.headers,
        ['x-response-time', `${Date.now() - startedAt}ms`],
        ['x-cache', metrics.cacheHit ? 'HIT' : 'MISS']
      ])
    });
  }
  return json({ error: 'not_found' }, 404);
}
