import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET, POST } from '@/app/api/ocr/recognize/route';
import { POST as guestTencent } from '@/app/api/tencent-ocr/route';
import { parseHomework } from '@/lib/homework';
import { OcrService } from '@/services/ocr-service';

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  systemConfig: { findUnique: vi.fn() },
  ocrUsageLog: { count: vi.fn(), create: vi.fn() },
  ocrCache: { findUnique: vi.fn(), upsert: vi.fn() },
}));
const session = vi.hoisted(() => vi.fn());
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('next/headers', () => ({ cookies: () => ({ get: session }) }));
vi.mock('@/lib/auth', () => ({ verifyToken: async () => ({ uid: 'test' }) }));
const secret = 'x'.repeat(48);
const upstream = vi.fn();
const request = (body: object, headers: Record<string, string> = {}) =>
  new Request('http://localhost/api/ocr/recognize', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const image = { imageBase64: 'data:image/jpeg;base64,YWJj' };
function vision() {
  vi.stubEnv('PACE_OCR_PROVIDER', 'vision');
  vi.stubEnv('PACE_VISION_TOKEN', secret);
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const key of [
    'PACE_OCR_PROVIDER',
    'PACE_VISION_TOKEN',
    'PACE_VISION_HOST',
    'PACE_VISION_PORT',
    'PACE_VISION_ALLOW_GUESTS',
  ])
    vi.stubEnv(key, undefined);
  vi.stubGlobal('fetch', upstream);
  session.mockReturnValue({ value: 'test' });
  db.user.findUnique.mockResolvedValue({ level: 'FREE' });
  db.ocrUsageLog.count.mockResolvedValue(0);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('Mac 只接收裁剪图的二进制和独立令牌，识别结果直接核对，不读写腾讯云缓存、密钥和配额', async () => {
  vision();
  const policy = await GET();
  expect(policy.headers.get('cache-control')).toBe('no-store');
  expect(await policy.json()).toEqual({ provider: 'vision', allowGuests: false });
  upstream.mockResolvedValue(Response.json({ text: '数学：练习册 P39\n英语：朗读课文18分钟' }));
  const result = await POST(request({ ...image, provider: 'vision' }));
  const rows = parseHomework((await result.json()).text);
  expect(rows[0]).toMatchObject({ title: '练习册 P39', tags: ['数学'] });
  expect(rows[1]).toMatchObject({ title: '朗读课文', minutes: 18, tags: ['英语'] });
  expect(upstream).toHaveBeenCalledWith(
    'http://127.0.0.1:17658/recognize',
    expect.objectContaining({
      headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/octet-stream' },
      body: Buffer.from('abc'),
      redirect: 'error',
      cache: 'no-store',
    }),
  );
  expect(db.systemConfig.findUnique).not.toHaveBeenCalled();
  expect(db.ocrCache.findUnique).not.toHaveBeenCalled();
  expect(db.ocrCache.upsert).not.toHaveBeenCalled();
  expect(db.ocrUsageLog.count).not.toHaveBeenCalled();
  expect(db.ocrUsageLog.create).not.toHaveBeenCalled();
});

it('访客需显式启用，容器用宿主机地址，无需用户密钥', async () => {
  vision();
  session.mockReturnValue(undefined);
  expect((await POST(request(image))).status).toBe(401);
  vi.stubEnv('PACE_VISION_ALLOW_GUESTS', '1');
  vi.stubEnv('PACE_VISION_HOST', 'host.docker.internal');
  upstream.mockResolvedValue(Response.json({ text: '数学' }));
  expect((await POST(request(image))).status).toBe(200);
  expect(upstream.mock.calls[0][0]).toBe('http://host.docker.internal:17658/recognize');
  expect(db.user.findUnique).not.toHaveBeenCalled();
});

it('Mac 失联时不会把图片发送到云端，旧版访客代理也不可用', async () => {
  vision();
  upstream.mockRejectedValue(new Error('unavailable'));
  expect((await POST(request(image))).status).toBe(503);
  expect((await guestTencent(request(image))).status).toBe(409);
  expect(upstream).toHaveBeenCalledTimes(1);
  expect(upstream.mock.calls[0][0]).toContain('127.0.0.1');
});

it('客户端打开裁剪框后切换服务，不能将已确认的选区交给另一端', async () => {
  expect((await POST(request({ ...image, provider: 'vision' }))).status).toBe(409);
  vision();
  expect((await POST(request({ ...image, provider: 'tencent' }))).status).toBe(409);
  expect(upstream).not.toHaveBeenCalled();
});

it('未知配置、令牌缺失、错误目标地址均禁止识别', async () => {
  vi.stubEnv('PACE_OCR_PROVIDER', 'vison');
  expect((await GET()).status).toBe(503);
  vi.stubEnv('PACE_OCR_PROVIDER', 'vision');
  expect((await POST(request(image))).status).toBe(503);
  vi.stubEnv('PACE_OCR_PROVIDER', undefined);
  vi.stubEnv('PACE_VISION_TOKEN', secret);
  vi.stubEnv('PACE_VISION_HOST', 'example.org');
  expect((await GET()).status).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
});

it('拒绝损坏或过大的提交', async () => {
  vision();
  expect((await POST(request({ imageBase64: '!!!' }))).status).toBe(400);
  expect((await POST(request(image, { 'content-length': '8000000' }))).status).toBe(413);
  expect((await POST(request({ imageBase64: 'a'.repeat(6 * 1024 * 1024) }))).status).toBe(413);
  expect(upstream).not.toHaveBeenCalled();
});

it('已有部署默认保留腾讯云、服务端密钥、按日配额与缓存', async () => {
  expect(await (await GET()).json()).toEqual({ provider: 'tencent', allowGuests: true });
  db.systemConfig.findUnique
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({
      value: JSON.stringify([{ isActive: true, secretId: 'id', secretKey: 'key' }]),
    });
  upstream.mockResolvedValue(
    Response.json({ Response: { TextDetections: [{ DetectedText: '数学：口算' }] } }),
  );
  const result = await POST(request({ ...image, provider: 'tencent' }));
  expect(await result.json()).toEqual({ text: '数学：口算' });
  expect(upstream.mock.calls[0][0]).toBe('https://ocr.tencentcloudapi.com/');
  expect(upstream.mock.calls[0][1].body).toBe('{"ImageBase64":"YWJj"}');
  expect(db.ocrUsageLog.create).toHaveBeenCalledOnce();
  expect(db.ocrCache.upsert).toHaveBeenCalledOnce();
  db.ocrUsageLog.count.mockResolvedValue(1);
  expect((await POST(request(image))).status).toBe(429);
  expect(upstream).toHaveBeenCalledOnce();
});

it('腾讯云访客代理保留原签名内容，移除用户 Cookie', async () => {
  vi.stubEnv('PACE_OCR_PROVIDER', 'tencent');
  const payload = { ImageBase64: 'YWJj' };
  upstream.mockResolvedValue(Response.json({ Response: { TextDetections: [] } }));
  const response = await guestTencent(
    request(payload, {
      authorization: 'TC3-HMAC-SHA256 test',
      'x-tc-timestamp': '1234',
      cookie: 'private',
    }),
  );
  expect(response.status).toBe(200);
  const options = upstream.mock.calls[0][1];
  expect(options.headers.Authorization).toBe('TC3-HMAC-SHA256 test');
  expect(new Headers(options.headers).has('cookie')).toBe(false);
  expect(options.body).toBe(JSON.stringify(payload));
});

it('浏览器访客使用 Vision 也只请求 Pace 统一接口', async () => {
  upstream.mockResolvedValue(Response.json({ text: '口算' }));
  expect(await OcrService.recognizeImage(image.imageBase64, false, 'vision')).toBe('口算');
  expect(upstream.mock.calls[0][0]).toBe('/api/ocr/recognize');
  expect(JSON.parse(upstream.mock.calls[0][1].body).provider).toBe('vision');
});
