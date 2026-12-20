# BitChord Holy Quran Addon

BitChord 1.9.1 addon server for the Holy Quran, backed by the MP3Quran v4 API.

## Endpoints

- `GET /manifest.json` - public addon manifest
- `GET /search` - protected BitChord search
- `GET /stream/:id` - protected BitChord stream lookup
- `GET /catalog/:id?skip=0` - protected paginated artists, mushafs, and playlists
- `GET /artist/:id`, `GET /album/:id`, `GET /playlist/:id` - protected collection details
- `GET /timings/:trackId?level=ayah|word|letter|phoneme` - protected Quran playback timings
- `GET /artwork/:id` - deterministic reciter/surah artwork fallback
- `GET /api/status` - public MP3Quran health and response-time status
- `GET /api/stats` - public privacy-safe page counters

## Search and audio quality

Search follows MP3Quran pagination and normalizes Arabic, honorifics, whitespace, and common Latin spellings. Broad searches use the cached catalogue instead of making a detail request for every result; exact reciter-plus-surah searches hydrate at most three candidate durations. If a duration is unavailable, the response leaves it `null` rather than guessing. Rare/compilation labels do not block a matching surah and reciter.

Search responses include `tracks`, `artists`, `albums`, and `playlists`. Collection IDs use MP3Quran recitation/riwayah codes rather than upstream numeric IDs. `/catalog/:id` returns stable pages of 100 mixed entries grouped into `reciters`, `mushafs`, and `playlists`; detail endpoints accept `skip` and `limit` for long artist/playlist track lists. Direct `streamURL` values in collection responses point to MP3Quran audio and do not require BitChord headers. The protected `/stream/:id` resolver remains available for clients that use the addon protocol.

Catalogue pages and non-empty normalized search results use a warm-instance TTL cache and, when configured, a shared Upstash Redis/Vercel KV cache. Expired entries are served stale while a background refresh runs. Upstream requests have a 3.2-second abort timeout; empty responses and upstream errors never replace a positive cached value. Search responses include `X-Cache` and `X-Response-Time`; stats responses include the same diagnostics and remain `Cache-Control: no-store`.

## MP3Quran v4 audio capabilities

The official [MP3Quran v4 OpenAPI specification](https://api.mp3quran.net/v4/openapi.json) defines three recitation audio tiers: `original`, `mp3_64`, and `opus_48`. There is no FLAC tier in that specification. The manifest offers these three options in that order. Search tracks and stream responses report only tiers present for that audio file; they also include `availableQualities`, and include the API's actual `bitrate_kbps`, byte size, and SHA-256 where supplied. Missing measurements stay `null`; tier names are not used to invent measured bitrates. A requested tier falls back to another available tier in the manifest order, and a lossless request succeeds only if a real FLAC file is returned.

The timing endpoint proxies MP3Quran's ayah, word, letter, and phoneme timing resources. For example:

```bash
curl -i "https://bitchord-quran.vercel.app/timings/mahmoud-husary%2Fr1%3A18?level=word&ayah=1-3&include=alignment,audio"
```

It accepts validated `ayah`, `from_ms`, `to_ms`, and `at_ms` filters; `view=positions` is supported for word/letter/phoneme timings, and `phoneme` remains an MP3Quran beta feature. The endpoint is optional for clients; the server cannot make a client render timing data if that client does not support it.

The API also exposes live radios, spoken translations, tafsir audio, Quran text, clips, divisions, and editorial collections. Those are distinct media/data types, not additional recitation quality tiers; this addon currently uses the recitation/catalogue/search APIs and timing resources rather than mixing unrelated streams into reciter search results.

## Environment

```env
BITCHORD_HOSTS=bitchord-quran.vercel.app
```

BitChord authentication is always enforced on protected routes. There is no log-only or bypass mode.

## Playlist exporter

The standalone Node.js exporter writes JSON track chunks for each reciter/riwayah collection, one M3U8 per collection, and M3U8 playlists for all 114 surahs. It uses direct HTTPS MP3Quran URLs and only exports a track when an audio URL is available.

```bash
npm run export:playlists -- --out ./playlists
```

The output directory contains `index.json`, `json/`, and `m3u8/`. Existing files with the same names are replaced; unrelated files are not removed. To see the command syntax:

```bash
npm run export:playlists -- --help
```

## Local

```bash
npm start
```

## Vercel

Import this repository into Vercel and configure the environment variables above.

## Vercel Logs

The server emits structured JSON events for debugging:

- `addon_request`: incoming manifest, search, collection, or stream request
- `bitchord_rejection`: rejected requests and auth error codes
- `addon_search`: normalized query, result count, total/upstream time, cache state, and auth outcome
- `addon_stream`: resolved track, quality, status, total/upstream time, cache state, and auth outcome
- `collection_request_failed`: failed artist, album, playlist, or catalog request
- `addon_response`: manifest responses

In Vercel, open **Project → Logs** and filter with:

```text
"addon_search"
"addon_stream"
"bitchord_rejection"
```

## Public verification

```bash
curl -i https://bitchord-quran.vercel.app/
curl -i https://bitchord-quran.vercel.app/manifest.json
curl -i https://bitchord-quran.vercel.app/api/status
curl -i https://bitchord-quran.vercel.app/api/stats
curl -i "https://bitchord-quran.vercel.app/search?q=test" # expect 401 without auth
curl -i https://bitchord-quran.vercel.app/stream/anything # expect 401 without auth
curl -i https://bitchord-quran.vercel.app/catalog/root # expect 401 without auth
curl -i "https://bitchord-quran.vercel.app/timings/mahmoud-husary%2Fr1%3A18?level=ayah" # expect 401 without auth
curl -i -X OPTIONS https://bitchord-quran.vercel.app/album/test
curl -i -X POST https://bitchord-quran.vercel.app/api/stats/copy
```

The manifest response includes an ETag and can return `304 Not Modified` when the caller sends `If-None-Match`. Stats and status responses remain `Cache-Control: no-store`.

Measure the protected endpoint from PowerShell:

```bash
curl.exe -sS -o NUL -w "first: %{time_total}s\n" "https://bitchord-quran.vercel.app/search?q=test"
curl.exe -sS -o NUL -w "repeat: %{time_total}s\n" "https://bitchord-quran.vercel.app/search?q=test"
```

Without valid BitChord auth, these calls should return `401` and only measure the auth gate. Use the official BitChord client to measure a real authenticated search; a normalized cached query should report `X-Cache: HIT` and complete without waiting for MP3Quran.
