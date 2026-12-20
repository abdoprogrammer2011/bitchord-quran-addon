import { handleManifestRequest } from '../src/server.mjs';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('content-type', 'application/json');
    res.setHeader('cache-control', 'no-store');
    res.end(JSON.stringify({ error: 'method_not_allowed' }));
    return;
  }

  const protocol = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const originalUrl = req.headers['x-vercel-original-path']
    || req.headers['x-original-uri']
    || req.headers['x-forwarded-uri']
    || '/manifest.json';
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value !== undefined) {
      headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
    }
  }

  const request = new Request(new URL(originalUrl, `${protocol}://${host}`), {
    method: req.method,
    headers
  });
  const response = await handleManifestRequest(request, process.env);
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(new Uint8Array(await response.arrayBuffer()));
}
