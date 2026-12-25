export type OcrProvider = 'vision' | 'tencent';
export type OcrPolicy = { provider: OcrProvider; allowGuests: boolean };

// Resolve at request time so moving the same app image between hosts needs no rebuild.
// Never expose the endpoint or the shared secret to the browser.
export function ocrPolicy(): OcrPolicy | null {
  const {
    PACE_OCR_PROVIDER,
    PACE_VISION_TOKEN,
    PACE_VISION_HOST,
    PACE_VISION_PORT,
    PACE_VISION_ALLOW_GUESTS,
  } = process.env;
  const hasVision = [PACE_VISION_TOKEN, PACE_VISION_HOST, PACE_VISION_PORT, PACE_VISION_ALLOW_GUESTS].some(
    (v) => v !== undefined,
  );
  const provider = PACE_OCR_PROVIDER ?? (hasVision ? 'vision' : 'tencent');
  if (provider === 'tencent') return { provider, allowGuests: true };
  if (provider !== 'vision' || !visionEndpoint()) return null;
  return { provider, allowGuests: PACE_VISION_ALLOW_GUESTS === '1' };
}

function visionEndpoint() {
  const host = process.env.PACE_VISION_HOST ?? '127.0.0.1';
  const port = Number(process.env.PACE_VISION_PORT ?? 17658);
  const token = process.env.PACE_VISION_TOKEN;
  if (
    !['127.0.0.1', 'host.docker.internal'].includes(host) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !token ||
    !/^[a-zA-Z0-9_-]{32,128}$/.test(token)
  )
    return null;
  return { url: 'http://' + host + ':' + port + '/recognize', token };
}

export async function recognizeOnMac(base64: string) {
  const endpoint = visionEndpoint();
  if (!endpoint) return Response.json({ error: 'Mac 识别配置不完整' }, { status: 503 });
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > 4 * 1024 * 1024)
    return Response.json({ error: '图片过大，请缩小选区' }, { status: 413 });
  try {
    const result = await fetch(endpoint.url, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + endpoint.token,
        'Content-Type': 'application/octet-stream',
      },
      body: bytes,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(50_000),
    });
    if (result.status === 422) return Response.json({ error: '无法读取图片，请重新拍照' }, { status: 422 });
    if (result.ok) {
      const data = await result.json();
      if (typeof data?.text === 'string')
        return Response.json({ text: data.text }, { headers: { 'Cache-Control': 'no-store' } });
    }
  } catch {
    // No automatic fallback. A cloud upload requires switching the deployment policy.
  }
  return Response.json(
    { error: '暂时无法用 Mac 识别，照片没有发送到腾讯云。请重试或粘贴文字。' },
    { status: 503 },
  );
}

const maxBody = 6 * 1024 * 1024;
export async function readOcrBody(req: Request) {
  if (!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
    return Response.json({ error: '请使用 JSON 提交图片' }, { status: 415 });
  const tooLarge = () => Response.json({ error: '图片过大，请缩小选区' }, { status: 413 });
  if (Number(req.headers.get('content-length')) > maxBody) return tooLarge();
  if (!req.body) return Response.json({ error: '缺少图片数据' }, { status: 400 });
  const reader = req.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBody) {
      await reader.cancel();
      return tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
