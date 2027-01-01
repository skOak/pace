import type { Prisma } from '@prisma/client';
import { blankBoard } from './family';

export function guardianAccess(parentId: string) {
  return { guardians: { some: { parentId } } };
}

export function managedLearner(parentId: string) {
  return { role: 'HOME_CHILD', deskLink: guardianAccess(parentId) };
}

export const memberInfo = {
  select: { uid: true, nickname: true, homeAccount: { select: { username: true } } },
} satisfies Prisma.UserDefaultArgs;

export function person(user: Prisma.UserGetPayload<typeof memberInfo>) {
  const username = user.homeAccount!.username;
  return { uid: user.uid, name: user.nickname || username, username };
}

export async function ensureDesk(tx: Prisma.TransactionClient, childId: string) {
  // An unpaired child from an earlier release may not have a board yet.
  await tx.familyLink.upsert({
    where: { childId },
    create: { childId, board: JSON.parse(JSON.stringify(blankBoard())) },
    update: {},
  });
}

// Called in the same transaction as the action. Never trust a client-supplied author.
export function recordFamilyEvent(
  tx: Prisma.TransactionClient, childId: string, actorId: string, action: string, subject: string,
) {
  return tx.familyEvent.create({
    data: { childId, actorId, action, subject: subject.slice(0, 300) },
    select: { id: true },
  });
}

export class MembershipConflict extends Error {}

// Serialize membership edits with board writes. A stale invite or board revision
// must not make a removed parent regain access.
export async function setGuardian(
  tx: Prisma.TransactionClient, childId: string, parentId: string, grant: boolean, actorId: string,
  invite?: string,
) {
  const parent = await tx.user.findUnique({
    where: { uid: parentId, role: 'HOME_PARENT', homeAccount: { isNot: null } },
    ...memberInfo,
  });
  const child = await tx.user.findUnique({
    where: { uid: childId, role: 'HOME_CHILD', homeAccount: { isNot: null } }, select: { uid: true },
  });
  if (!parent || !child) throw new MembershipConflict('请检查家长和孩子账号');
  if (grant && !invite) await ensureDesk(tx, childId);
  const changed = await tx.familyLink.updateMany({
    where: {
      childId,
      guardians: grant ? { none: { parentId } } : { some: { parentId } },
      ...(invite ? { invite, expires: { gt: new Date() } } : {}),
    },
    data: { revision: { increment: 1 }, invite: null, expires: null },
  });
  if (!changed.count) throw new MembershipConflict('配对码已失效或关联已变化，请刷新后重试');
  if (grant) await tx.familyGuardian.create({ data: { childId, parentId } });
  else await tx.familyGuardian.delete({ where: { childId_parentId: { childId, parentId } } });
  await recordFamilyEvent(tx, childId, actorId, grant ? '关联家长' : '解除关联', person(parent).name);
}
