import { handleRequest } from '../src/server.mjs';

export async function handleVercelRequest(req, res) {
  const protocol = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const originalUrl = req.headers['x-vercel-original-path']
    || req.headers['x-original-uri']
    || req.headers['x-forwarded-uri']
    || req.url
    || '/';
  const url = new URL(originalUrl, `${protocol}://${host}`);
  const headers = new Headers();

  for (const [name, value] of Object.entries(req.headers)) {
    if (value !== undefined) {
      headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
    }
  }

  const request = new Request(url, {
    method: req.method,
    headers
  });
  const response = await handleRequest(request, process.env);

  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  const body = new Uint8Array(await response.arrayBuffer());
  res.end(body);
}

export default handleVercelRequest;
