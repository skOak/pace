import { execFile } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import { accessSync, constants } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const binary = fileURLToPath(new URL('../../build/pace-vision', import.meta.url));
accessSync(binary, constants.X_OK);
const token = process.env.PACE_VISION_TOKEN;
if (!token || !/^[a-zA-Z0-9_-]{32,128}$/.test(token)) {
  throw new Error('请配置独立的 PACE_VISION_TOKEN，建议使用 openssl rand -hex 32 生成');
}
const secret = Buffer.from('Bearer ' + token);
const maxBytes = 4 * 1024 * 1024;
let active = 0;

function recognize(image) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      binary,
      [],
      {
        timeout: 45_000,
        maxBuffer: 256 * 1024,
        env: { HOME: process.env.HOME, TMPDIR: process.env.TMPDIR },
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout.trim())),
    );
    child.stdin.on('error', reject);
    child.stdin.end(image);
  });
}

const server = createServer({ requestTimeout: 15_000 }, async (req, res) => {
  function reply(status, body = {}) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }
  if (req.method === 'GET' && req.url === '/health') return reply(200, { ok: true });
  if (req.method !== 'POST' || req.url !== '/recognize') return reply(404);
  const auth = Buffer.from(req.headers.authorization ?? '');
  if (auth.length !== secret.length || !timingSafeEqual(auth, secret)) return reply(401);
  if (req.headers['content-type'] !== 'application/octet-stream') return reply(415);
  const size = Number(req.headers['content-length']);
  if (!Number.isInteger(size) || size < 1 || size > maxBytes) return reply(413);
  if (active >= 2) return reply(503);
  active++;
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const text = await recognize(Buffer.concat(chunks));
    reply(200, { text });
  } catch (error) {
    reply(error.code === 2 ? 422 : 500);
  } finally {
    active--;
  }
});

// Only the Pace server talks to this process. Keep it off the LAN.
const port = Number(process.env.PACE_VISION_PORT || 17658);
server.listen(port, '127.0.0.1', () => console.log('Pace Vision listening on 127.0.0.1:' + port));
