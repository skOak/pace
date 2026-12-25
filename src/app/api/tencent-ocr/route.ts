import { ocrPolicy, readOcrBody } from '@/lib/ocr-server';

// Guest users sign with their own Tencent credentials. Forward the exact signed
// bytes, never the visitor's cookies. Guard old clients after a switch to Vision.
export async function POST(req: Request) {
  if (ocrPolicy()?.provider !== 'tencent')
    return Response.json({ error: '当前部署未启用腾讯云识别，请重新打开图片' }, { status: 409 });
  const authorization = req.headers.get('authorization');
  const timestamp = req.headers.get('x-tc-timestamp');
  if (!authorization?.startsWith('TC3-HMAC-SHA256 ') || !timestamp)
    return Response.json({ error: '缺少腾讯云签名' }, { status: 401 });
  const body = await readOcrBody(req);
  if (typeof body !== 'string') return body;
  try {
    const result = await fetch('https://ocr.tencentcloudapi.com/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Authorization: authorization,
        'X-TC-Timestamp': timestamp,
        'X-TC-Action': 'GeneralAccurateOCR',
        'X-TC-Version': '2018-11-19',
        'X-TC-Region': 'ap-guangzhou',
        'X-TC-Language': 'zh-CN',
      },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(25_000),
      body,
    });
    return new Response(result.body, {
      status: result.status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  } catch {
    return Response.json({ error: '腾讯云暂时无法连接' }, { status: 502 });
  }
}
