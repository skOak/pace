import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth';
import prisma from '@/lib/prisma';
import crypto from 'crypto';
import { ocrPolicy, readOcrBody, recognizeOnMac } from '@/lib/ocr-server';

function sha256Hex(msg: string): string {
  return crypto.createHash('sha256').update(msg).digest('hex');
}

function sign(key: string | Buffer, msg: string): Buffer {
  return crypto.createHmac('sha256', key).update(msg).digest();
}

export async function GET() {
  const policy = ocrPolicy();
  return NextResponse.json(policy ?? { error: '识别服务配置不完整，请联系管理员' }, {
    status: policy ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function POST(req: Request) {
  try {
    const policy = ocrPolicy();
    if (!policy) return NextResponse.json({ error: '识别服务配置不完整' }, { status: 503 });
    // The Tencent guest flow uses /api/tencent-ocr with the visitor's own signature.
    let userId: string | undefined;
    if (policy.provider === 'tencent' || !policy.allowGuests) {
      const token = (await cookies()).get('auth_token')?.value;
      const payload = token ? await verifyToken(token) : null;
      if (typeof payload?.uid !== 'string' || !payload.uid)
        return NextResponse.json({ error: '请先登录再识别作业' }, { status: 401 });
      userId = payload.uid;
    }
    const raw = await readOcrBody(req);
    if (typeof raw !== 'string') return raw;
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: '无效的请求' }, { status: 400 });
    }
    if (body?.provider !== undefined && body.provider !== policy.provider)
      return NextResponse.json({ error: '识别方式已更改，请重新打开图片并确认' }, { status: 409 });
    if (typeof body?.imageBase64 !== 'string')
      return NextResponse.json({ error: '缺少图片数据' }, { status: 400 });
    const cleanBase64 = body.imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, '');
    if (!cleanBase64 || cleanBase64.length % 4 !== 0 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(cleanBase64))
      return NextResponse.json({ error: '图片数据格式错误' }, { status: 400 });

    if (userId) {
      const user = await prisma.user.findUnique({ where: { uid: userId }, select: { level: true } });
      if (!user) return NextResponse.json({ error: '用户不存在' }, { status: 404 });
      if (policy.provider === 'tencent')
        return await recognizeOnTencent(userId, user.level, cleanBase64, body.type);
    }
    // Vision reads no Tencent credentials, cached results or billing quotas.
    return await recognizeOnMac(cleanBase64);
  } catch {
    return NextResponse.json({ error: '服务器无法完成识别，请稍后重试' }, { status: 500 });
  }
}

async function recognizeOnTencent(userId: string, level: string, cleanBase64: string, type: unknown) {
  const quotaRow = await prisma.systemConfig.findUnique({ where: { key: 'ocr_quotas' } });
  let freeQuota = 1;
  let proQuota = 100;
  if (quotaRow) {
    try {
      const parsed = JSON.parse(quotaRow.value);
      freeQuota = parsed.free ?? 1;
      proQuota = parsed.pro ?? 100;
    } catch {
      /* Keep the default quotas for malformed settings. */
    }
  }
  const limit = level === 'PRO' ? proQuota : freeQuota;
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const usageCount = await prisma.ocrUsageLog.count({
    where: { userId, created_at: { gte: startOfDay } },
  });

  if (usageCount >= limit) {
    return NextResponse.json(
      {
        error: 'QUOTA_EXCEEDED',
        message: '今日腾讯云识别次数已用完，可以粘贴文字或手动添加作业。',
      },
      { status: 429 },
    );
  }

  const imageMd5 = crypto.createHash('md5').update(cleanBase64).digest('hex');
  const cached = await prisma.ocrCache.findUnique({ where: { image_md5: imageMd5 } });

  if (cached) {
    await prisma.ocrUsageLog.create({ data: { userId } });
    return NextResponse.json({ text: cached.result });
  }

  // Get Active Config from DB
  const configRow = await prisma.systemConfig.findUnique({ where: { key: 'ocr_configs' } });
  if (!configRow) {
    return NextResponse.json({ error: '服务端暂未配置OCR密钥' }, { status: 500 });
  }
  const ocrConfigs: { isActive: boolean; secretId: string; secretKey: string }[] = JSON.parse(
    configRow.value,
  );
  const activeConfig = ocrConfigs.find((c) => c.isActive);
  if (!activeConfig) {
    return NextResponse.json({ error: '服务端未激活任何OCR配置' }, { status: 500 });
  }

  const secretId = activeConfig.secretId;
  const secretKey = activeConfig.secretKey;

  const endpoint = 'https://ocr.tencentcloudapi.com/';
  const host = 'ocr.tencentcloudapi.com';
  const service = 'ocr';
  const region = 'ap-guangzhou';
  const action = type === 'handwriting' ? 'GeneralHandwritingOCR' : 'GeneralAccurateOCR';
  const version = '2018-11-19';
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().split('T')[0];

  const payloadStr = JSON.stringify({ ImageBase64: cleanBase64 });

  const hashedPayload = sha256Hex(payloadStr);
  const canonicalRequest = `POST\n/\n\ncontent-type:application/json; charset=utf-8\nhost:${host}\n\ncontent-type;host\n${hashedPayload}`;

  const hashedCanonicalRequest = sha256Hex(canonicalRequest);
  const credentialScope = `${date}/${service}/tc3_request`;
  const stringToSign = `TC3-HMAC-SHA256\n${timestamp}\n${credentialScope}\n${hashedCanonicalRequest}`;

  const secretDate = sign(`TC3${secretKey}`, date);
  const secretService = sign(secretDate, service);
  const secretSigning = sign(secretService, 'tc3_request');
  const signatureBuf = sign(secretSigning, stringToSign);
  const signature = signatureBuf.toString('hex');

  const authorization = `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, SignedHeaders=content-type;host, Signature=${signature}`;

  const tencentRes = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      'Content-Type': 'application/json; charset=utf-8',
      Host: host,
      'X-TC-Action': action,
      'X-TC-Version': version,
      'X-TC-Timestamp': timestamp.toString(),
      'X-TC-Region': region,
      'X-TC-Language': 'zh-CN',
    },
    body: payloadStr,
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(25_000),
  });

  if (!tencentRes.ok) {
    return NextResponse.json({ error: `OCR接口调用失败 (${tencentRes.status})` }, { status: 502 });
  }

  const result = await tencentRes.json();
  if (result.Response && result.Response.Error) {
    return NextResponse.json({ error: `OCR 识别出错: ${result.Response.Error.Message}` }, { status: 500 });
  }

  if (!result.Response || !result.Response.TextDetections) {
    return NextResponse.json({ text: '' });
  }

  const lines: string[] = result.Response.TextDetections.map(
    (item: { DetectedText: string }) => item.DetectedText,
  );
  const cleanedText = lines
    .filter((line: string) => {
      const trimmed = line.trim();
      if (/^\d{1,3}$/.test(trimmed)) return false;
      if (/^[.、\-*+~_]{1,3}$/.test(trimmed)) return false;
      return true;
    })
    .join('\n');

  await prisma.ocrCache.upsert({
    where: { image_md5: imageMd5 },
    update: {},
    create: { image_md5: imageMd5, result: cleanedText },
  });

  await prisma.ocrUsageLog.create({ data: { userId } });

  return NextResponse.json({ text: cleanedText });
}
