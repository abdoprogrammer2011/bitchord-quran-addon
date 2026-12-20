import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

const API_ORIGIN = 'https://api.mp3quran.net';
const API_BASE = `${API_ORIGIN}/v4`;
const PAGE_SIZE = 100;
const FETCH_TIMEOUT_MS = 4000;

function slug(value) {
  return String(value || 'unknown')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'unknown';
}

function surahNumbers(recitation) {
  return [...new Set((recitation.coverage?.surahs || []).map((item) =>
    Number(typeof item === 'object' ? item.number ?? item.surah_number : item)
  ).filter((number) => Number.isInteger(number) && number >= 1 && number <= 114))]
    .sort((a, b) => a - b);
}

export function resolveAudioUrl(recitation, surahNumber, quality = 'original') {
  const files = recitation.audio?.files || recitation.files || {};
  const order = quality === 'mp3_64'
    ? ['mp3_64', 'opus_48', 'original']
    : quality === 'opus_48'
      ? ['opus_48', 'mp3_64', 'original']
      : ['original', 'mp3_64', 'opus_48'];
  for (const tier of order) {
    const entry = files[tier];
    let path = typeof entry === 'string' ? entry : entry?.url;
    if (!path) continue;
    path = path.replace(/\{surah(?::(\d+)d)?\}/gi, (_match, width) =>
      String(surahNumber).padStart(Number(width) || 0, '0')
    );
    if (/^https:\/\//i.test(path)) {
      try {
        const url = new URL(path);
        if (url.protocol === 'https:') return url.href;
      } catch {
        continue;
      }
    }
    const base = entry?.base_url || entry?.baseUrl ||
      recitation.audio?.base ||
      recitation.audio?.base_url || recitation.audio?.baseUrl ||
      files.base || files.base_url || files.baseUrl;
    if (!base) continue;
    try {
      const url = new URL(path, base.endsWith('/') ? base : `${base}/`);
      if (url.protocol === 'https:') return url.href;
    } catch {
      continue;
    }
  }
  return null;
}

export function toM3u8(playlist) {
  const lines = ['#EXTM3U', `#PLAYLIST:${playlist.title}`];
  for (const track of playlist.tracks || []) {
    if (!track.streamURL) continue;
    lines.push(`#EXTINF:${Number.isFinite(track.duration) ? track.duration : -1},${track.artist} - ${track.title}`);
    lines.push(track.streamURL);
  }
  return `${lines.join('\n')}\n`;
}

export function buildCollectionRows(recitations, surahs) {
  const byNumber = new Map(surahs.map((surah) => [Number(surah.number), surah]));
  return recitations.flatMap((recitation) => {
    const riwayahs = recitation.riwayahs?.length
      ? recitation.riwayahs
      : [{ code: 'all', name: 'غير محدد' }];
    return riwayahs.map((riwayah) => {
      const riwayahCode = slug(riwayah.code || riwayah.name);
      const style = String(recitation.style || 'default');
      const id = `${String(recitation.code).replace(/\//g, '--')}--${riwayahCode}--${slug(style)}`;
      const artist = recitation.reciter?.name || recitation.reciter?.code || recitation.code;
      const title = `${artist} — ${riwayah.name || riwayahCode} — ${style}`;
      const tracks = surahNumbers(recitation).flatMap((number) => {
        const surah = byNumber.get(number);
        const streamURL = resolveAudioUrl(recitation, number);
        if (!surah || !streamURL) return [];
        return [{
          id: `${recitation.code}:${number}`,
          title: surah.name || `Surah ${number}`,
          artist,
          album: `${riwayah.name || riwayahCode} — ${style}`,
          duration: null,
          streamURL
        }];
      });
      return { id, title, artist, riwayah: riwayah.name || riwayahCode, style, tracks };
    });
  }).sort((a, b) => a.id.localeCompare(b.id));
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: controller.signal
    });
    if (!response.ok) {
      const error = new Error(`MP3Quran request failed with status ${response.status}`);
      error.retryAfter = response.headers.get('retry-after');
      throw error;
    }
    return response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCatalogue(path) {
  let next = new URL(`${API_BASE}${path}`, API_ORIGIN);
  next.searchParams.set('locale', 'ar');
  const items = [];
  const seen = new Set();
  for (let page = 0; next && page < 100; page++) {
    if (next.origin !== API_ORIGIN || !next.pathname.startsWith('/v4/')) {
      throw new Error('Rejected MP3Quran pagination URL outside the v4 API');
    }
    const document = await fetchJson(next);
    if (Array.isArray(document.data)) items.push(...document.data);
    if (!document.links?.next) {
      next = null;
      continue;
    }
    next = new URL(document.links.next, API_ORIGIN);
    if (seen.has(next.href)) throw new Error('MP3Quran pagination loop detected');
    seen.add(next.href);
  }
  if (next) throw new Error('MP3Quran pagination exceeded 100 pages');
  return items;
}

async function writePlaylistFiles(outputDirectory, collections, surahs) {
  const jsonDirectory = resolve(outputDirectory, 'json');
  const m3uDirectory = resolve(outputDirectory, 'm3u8');
  await Promise.all([
    mkdir(jsonDirectory, { recursive: true }),
    mkdir(m3uDirectory, { recursive: true })
  ]);
  const summary = [];
  for (const collection of collections) {
    const fileSlug = slug(collection.id);
    const chunkCount = Math.max(1, Math.ceil(collection.tracks.length / PAGE_SIZE));
    for (let chunk = 0; chunk < chunkCount; chunk++) {
      const tracks = collection.tracks.slice(chunk * PAGE_SIZE, (chunk + 1) * PAGE_SIZE);
      const payload = {
        id: collection.id,
        title: collection.title,
        artist: collection.artist,
        riwayah: collection.riwayah,
        style: collection.style,
        trackCount: collection.tracks.length,
        skip: chunk * PAGE_SIZE,
        tracks
      };
      await writeFile(
        resolve(jsonDirectory, `${fileSlug}-${String(chunk + 1).padStart(3, '0')}.json`),
        `${JSON.stringify(payload, null, 2)}\n`,
        'utf8'
      );
    }
    await writeFile(
      resolve(m3uDirectory, `${fileSlug}.m3u8`),
      toM3u8(collection),
      'utf8'
    );
    summary.push({
      id: collection.id,
      title: collection.title,
      trackCount: collection.tracks.length,
      jsonChunks: chunkCount,
      m3u8: `m3u8/${fileSlug}.m3u8`
    });
  }

  const bySurah = new Map(surahs.map((surah) => [Number(surah.number), []]));
  for (const collection of collections) {
    for (const track of collection.tracks) {
      const number = Number(track.id.slice(track.id.lastIndexOf(':') + 1));
      bySurah.get(number)?.push(track);
    }
  }
  for (const [number, tracks] of bySurah) {
    const surah = surahs.find((item) => Number(item.number) === number);
    const title = surah?.name || `Surah ${number}`;
    await writeFile(
      resolve(m3uDirectory, `surah-${String(number).padStart(3, '0')}-${slug(title)}.m3u8`),
      toM3u8({ title, tracks }),
      'utf8'
    );
  }
  await writeFile(
    resolve(outputDirectory, 'index.json'),
    `${JSON.stringify({ generatedAt: new Date().toISOString(), collections: summary }, null, 2)}\n`,
    'utf8'
  );
  return summary;
}

export async function exportPlaylists(outputDirectory) {
  const [recitations, surahs] = await Promise.all([
    fetchCatalogue('/recitations'),
    fetchCatalogue('/surahs')
  ]);
  const collections = buildCollectionRows(recitations, surahs);
  return writePlaylistFiles(outputDirectory, collections, surahs);
}

async function main(args) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: npm run export:playlists -- [--out <directory>]');
    console.log('Exports per-reciter/riwayah JSON chunks and M3U8 files, plus 114 surah playlists.');
    return;
  }
  const outputFlag = args.indexOf('--out');
  const outputDirectory = resolve(outputFlag >= 0 ? args[outputFlag + 1] || 'playlists' : 'playlists');
  const collections = await exportPlaylists(outputDirectory);
  console.log(`Exported ${collections.length} reciter/riwayah collections to ${basename(outputDirectory)}`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`Playlist export failed: ${error.message}`);
    process.exitCode = 1;
  });
}
