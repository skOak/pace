import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { type Board, type FamilyData, type Member } from '@/lib/family';
import prisma from '@/lib/prisma';
import {
  ensureDesk, guardianAccess, memberInfo, MembershipConflict, person, setGuardian,
} from '@/lib/home-members';

const fail = (error: string, status = 400) => Response.json({ error }, { status });
const ok = () => Response.json({ ok: true });

async function directory(uid: string) {
  const admin = await prisma.homeAccount.findUnique({ where: { userId: uid }, select: { founder: true } });
  if (!admin?.founder) return;
  // Administrators can grant access, but learning records still require a grant.
  const all = await prisma.user.findMany({
    where: { role: { in: ['HOME_PARENT', 'HOME_CHILD'] }, homeAccount: { isNot: null } },
    orderBy: { created_at: 'asc' },
    select: {
      ...memberInfo.select, role: true,
      deskLink: { select: { guardians: { select: { parentId: true } } } },
    },
  });
  return {
    parents: all.filter(u => u.role === 'HOME_PARENT').map(person),
    children: all.filter(u => u.role === 'HOME_CHILD').map(u => ({
      ...person(u), parentIds: u.deskLink?.guardians.map(g => g.parentId) ?? [],
    })),
  };
}

export async function homeFamily(
  uid: string, role: string, todayBoard: (raw: Prisma.JsonValue, childId: string) => Promise<Board>,
) {
  const parent = role === 'HOME_PARENT';
  if (!parent && role !== 'HOME_CHILD') return fail('账号身份不符', 403);
  const links = await prisma.familyLink.findMany({
    where: {
      child: { role: 'HOME_CHILD', homeAccount: { isNot: null } },
      ...(parent ? guardianAccess(uid) : { childId: uid }),
    },
    include: {
      child: memberInfo,
      guardians: { include: { parent: memberInfo }, orderBy: { parentId: 'asc' } },
      events: { take: 20, orderBy: { id: 'desc' }, include: { actor: memberInfo } },
    },
  });
  const data: FamilyData = { own: null, children: [], directory: parent ? await directory(uid) : undefined };
  for (const link of links) {
    const { childId, revision, board } = link;
    if (!parent && link.invite && link.expires && link.expires.getTime() > Date.now())
      data.invite = link.invite;
    if (!link.guardians.length) continue;
    const guardians = link.guardians.map(g => person(g.parent));
    const member: Member = {
      childId, revision, guardians,
      name: parent ? person(link.child).name : guardians.map(g => g.name).join('、'),
      username: parent ? link.child.homeAccount?.username : undefined,
      board: parent ? await todayBoard(board, childId) : board as unknown as Board,
      events: link.events.map(({ id, actor, action, subject, createdAt }) => ({
        id, actor: person(actor), action, subject, createdAt: createdAt.toISOString(),
      })),
    };
    if (parent) data.children.push(member);
    else data.own = member;
  }
  return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function membership(uid: string, role: string, data: Record<string, unknown>) {
  const { type, childId, code } = data;
  try {
    if (role === 'HOME_CHILD') {
      if (type === 'invite') {
        const invite = randomBytes(8).toString('hex').toUpperCase();
        await prisma.$transaction(async tx => {
          await ensureDesk(tx, uid);
          await tx.familyLink.update({
            where: { childId: uid }, data: { invite, expires: new Date(Date.now() + 600000) },
          });
        });
        return Response.json({ invite });
      }
      if (type === 'cancelInvite' || (type === 'unlink' && childId === uid)) {
        const result = await prisma.familyLink.updateMany({
          where: { childId: uid, invite: { not: null } }, data: { invite: null, expires: null },
        });
        return result.count ? ok() : fail('孩子只能取消自己的配对码', 403);
      }
    }
    if (role !== 'HOME_PARENT') return fail('账号身份不符', 403);
    if (type === 'join') {
      if (typeof code !== 'string' || !/^[0-9A-F]{16}$/.test(code)) return fail('请检查配对码');
      const link = await prisma.familyLink.findUnique({ where: { invite: code }, select: { childId: true } });
      if (!link) return fail('配对码已失效');
      await prisma.$transaction(tx => setGuardian(tx, link.childId, uid, true, uid, code));
      return ok();
    }
    if (type === 'invite' || type === 'cancelInvite') return fail('请用孩子账号生成或取消配对码', 403);
    if (typeof childId !== 'string' || !childId) return fail('未指定书桌');
    if (type === 'unlink' && data.parentId === undefined) {
      await prisma.$transaction(tx => setGuardian(tx, childId, uid, false, uid));
      return ok();
    }
    if (type !== 'guardian' || typeof data.parentId !== 'string' || typeof data.linked !== 'boolean')
      return fail('请检查关联信息');
    const { parentId, linked } = data;
    const admin = await prisma.homeAccount.findUnique({ where: { userId: uid }, select: { founder: true } });
    if (!admin?.founder) return fail('仅家庭管理员可以为家长分配孩子', 403);
    await prisma.$transaction(tx => setGuardian(tx, childId, parentId, linked, uid));
    return ok();
  } catch (error) {
    if (error instanceof MembershipConflict) return fail(error.message, 409);
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2025'].includes(error.code))
      return fail('关联状态已变化，请刷新后重试', 409);
    throw error;
  }
}
