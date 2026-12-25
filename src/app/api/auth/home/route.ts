import { cookies } from 'next/headers';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { blankBoard } from '@/lib/family';
import { acceptsHomeRequest } from '@/lib/home-origin';
import {
  allowAttempt,
  issueSession,
  passwordHash,
  passwordMatches,
  readSession,
  usernameOf,
  validSetupCode,
} from '@/lib/home-auth';

const reply = (data: object, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
const fail = (error: string, status = 400) => reply({ error }, status);
const founder = () => prisma.homeAccount.findUnique({ where: { founder: true }, select: { userId: true } });
const session = async () => readSession((await cookies()).get('auth_token')?.value ?? '');

export async function GET() {
  if (process.env.PACE_DEPLOYMENT !== 'home') return fail('未启用', 404);
  return reply({ needsSetup: !(await founder()) });
}

export async function POST(req: Request) {
  if (process.env.PACE_DEPLOYMENT !== 'home') return fail('未启用', 404);
  if (!acceptsHomeRequest(req) || !req.headers.get('content-type')?.startsWith('application/json'))
    return fail('请从家庭入口打开', 403);
  if (Number(req.headers.get('content-length')) > 4096) return fail('请求过长', 413);
  const input = await req.json().catch(() => null);
  const action = input?.action;
  if (!['setup', 'login', 'child', 'reset', 'change'].includes(action)) return fail('未知操作');
  const password = input.password;
  if (
    typeof password !== 'string' ||
    !password.trim() ||
    password.length > 128 ||
    (action !== 'login' && password.length < 10)
  )
    return fail('密码请用 10 至 128 个字符');
  const username = usernameOf(input.username);
  if (!username && !['change', 'reset'].includes(action))
    return fail('账号请用 2 至 32 个汉字、字母、数字、短横线或下划线');
  try {
    const managing = ['child', 'reset', 'change'].includes(action);
    const actor = managing ? await session() : null;
    if (
      managing &&
      (!actor || actor.uid !== input.account || (action !== 'change' && actor.role !== 'HOME_PARENT'))
    )
      return fail('没有管理权限，请确认登录身份', 403);
    if (!(await allowAttempt(action === 'setup' ? '!setup' : actor ? '!manage:' + actor.uid : username)))
      return fail('操作过于频繁，稍后再试', 429);

    if (action === 'login') {
      const row = await prisma.homeAccount.findUnique({
        where: { username },
        include: { user: { select: { role: true } } },
      });
      if (
        !(await passwordMatches(password, row?.passwordHash)) ||
        !row ||
        !['HOME_PARENT', 'HOME_CHILD'].includes(row.user.role)
      )
        return fail('账号或密码不正确', 401);
      await issueSession(row.userId, row.version);
      return reply({ ok: true });
    }

    if (action === 'change' || action === 'reset') {
      const userId = String(actor!.uid);
      const me = await prisma.homeAccount.findUniqueOrThrow({ where: { userId } });
      if (
        typeof input.current !== 'string' ||
        input.current.length > 128 ||
        !(await passwordMatches(input.current, me.passwordHash))
      )
        return fail('当前密码不正确', 403);
      const target = action === 'change' ? userId : input.childId;
      if (typeof target !== 'string' || !target) return fail('请指定孩子');
      const hash = await passwordHash(password);
      const updated = await prisma.homeAccount.updateMany({
        where:
          action === 'change'
            ? { userId, version: me.version }
            : { userId: target, user: { role: 'HOME_CHILD', deskLink: { parentId: userId } } },
        data: { passwordHash: hash, version: { increment: 1 } },
      });
      if (!updated.count) return fail('无权修改或账号已变更', 403);
      if (action === 'change') await issueSession(userId, me.version + 1);
      return reply({ ok: true });
    }

    const setup = action === 'setup';
    if (setup && ((await founder()) || !validSetupCode(input.setupCode)))
      return fail('初始化码无效或家庭已创建', 403);
    const nickname = typeof input.nickname === 'string' ? input.nickname.trim().slice(0, 24) : '';
    const hash = await passwordHash(password);
    const created = await prisma.user.create({
      data: {
        email: randomUUID() + '@home.invalid',
        nickname: nickname || username,
        role: setup ? 'HOME_PARENT' : 'HOME_CHILD',
        homeAccount: { create: { username, passwordHash: hash, founder: setup ? true : null } },
        ...(setup
          ? {}
          : {
              deskLink: {
                create: {
                  parent: { connect: { uid: String(actor!.uid) } },
                  board: JSON.parse(JSON.stringify(blankBoard())),
                },
              },
            }),
      },
      select: { uid: true },
    });
    if (setup) await issueSession(created.uid, 1);
    return reply({ ok: true }, 201);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
      return fail('家庭已初始化或该账号已存在', 409);
    return fail('家庭服务暂时不可用，请稍后重试', 503);
  }
}
