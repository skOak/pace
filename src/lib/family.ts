import { type Homework, validHomework } from './homework';
import { type DeskRequest, TaskStatus } from './types';

export interface Progress {
  id: number;
  title: string;
  status: TaskStatus;
  minutes: number;
  estimate: number;
  request?: DeskRequest;
  signed?: boolean;
}
export interface Board {
  day: string;
  tasks: Progress[];
  pending: { id: string; day: string; rows: Homework[] }[];
  resolved: string[];
  points: number;
  granted: number[];
  wishes: { id: string; title: string; cost: number; requested: boolean }[];
  preset?: { id: string; focus: number; rest: number };
}
export interface Person {
  uid: string;
  name: string;
  username: string;
}
export interface FamilyActivity {
  id: number;
  actor: Person;
  action: string;
  subject: string;
  createdAt: string;
}
export interface Directory {
  parents: Person[];
  children: (Person & { parentIds: string[] })[];
}
export interface Member {
  guardians?: Person[];
  events?: FamilyActivity[];
  username?: string;
  childId: string;
  name: string;
  revision: number;
  board: Board;
}
export interface FamilyData {
  directory?: Directory;
  own: Member | null;
  children: Member[];
  invite?: string;
}
export const blankBoard = (): Board => ({
  day: '',
  tasks: [],
  pending: [],
  resolved: [],
  points: 0,
  granted: [],
  wishes: [],
});

export type FamilyAction =
  | { type: 'publish'; day: string; tasks: Progress[]; received: string[] }
  | { type: 'assign'; day: string; rows: Homework[] }
  | { type: 'resolve'; id: string }
  | { type: 'point'; id: number }
  | { type: 'wish'; title: string; cost: number }
  | { type: 'redeem' | 'fulfil' | 'remove' | 'cancel'; id: string }
  | { type: 'preset'; focus: number; rest: number };

export const requestNames = { help: '需要帮助', sign: '待签字', check: '待检查' };
function validDay(day: string) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day);
}
function ok(value: unknown): asserts value {
  if (!value) throw Error('操作无效，请刷新家庭页后重试');
}

// Only data explicitly shared from the child's desk may enter the family board.
export function changeBoard(old: Board, action: FamilyAction, role: 'parent' | 'child'): Board {
  const b = structuredClone(old);
  const child = ['publish', 'redeem', 'cancel'].includes(action.type);
  if (child !== (role === 'child')) throw Error('当前账号无此权限');
  switch (action.type) {
    case 'publish': {
      ok(
        validDay(action.day) &&
          Array.isArray(action.tasks) &&
          action.tasks.length <= 300 &&
          Array.isArray(action.received),
      );
      if (b.day !== action.day) b.granted = [];
      b.day = action.day;
      b.tasks = action.tasks.map((t) => {
        ok(
          Number.isSafeInteger(t.id) &&
            typeof t.title === 'string' &&
            t.title.length <= 300 &&
            Object.values(TaskStatus).includes(t.status) &&
            Number.isFinite(t.estimate) &&
            Number.isFinite(t.minutes),
        );
        const req = t.request;
        if (req)
          ok(
            ['help', 'sign', 'check'].includes(req.kind) && typeof req.id === 'string' && req.id.length <= 64,
          );
        return {
          id: t.id,
          title: t.title,
          status: t.status,
          estimate: t.estimate,
          minutes: t.minutes,
          signed: !!t.signed,
          ...(req ? { request: { id: req.id, kind: req.kind } } : {}),
        };
      });
      b.pending = b.pending.filter((p) => !action.received.includes(p.id));
      b.resolved = b.resolved.filter((id) => b.tasks.some((t) => t.request?.id === id));
      break;
    }
    case 'assign':
      ok(
        validDay(action.day) &&
          Array.isArray(action.rows) &&
          action.rows.length &&
          action.rows.length <= 50 &&
          action.rows.every(validHomework) &&
          b.pending.length < 20,
      );
      b.pending.push({
        day: action.day,
        id: crypto.randomUUID(),
        rows: action.rows.map(({ title, tags, sign, school, minutes }) => ({
          title,
          tags,
          sign,
          school,
          minutes,
        })),
      });
      break;
    case 'resolve':
      ok(b.tasks.some((t) => t.request?.id === action.id) && !b.resolved.includes(action.id));
      b.resolved.push(action.id);
      break;
    case 'point':
      ok(
        !b.granted.includes(action.id) &&
          b.tasks.some((t) => t.id === action.id && t.status === TaskStatus.COMPLETED),
      );
      b.granted.push(action.id);
      b.points++;
      break;
    case 'wish':
      ok(
        typeof action.title === 'string' &&
          action.title.trim() &&
          action.title.length <= 50 &&
          Number.isInteger(action.cost) &&
          action.cost > 0 &&
          action.cost <= 999 &&
          b.wishes.length < 30,
      );
      b.wishes.push({
        id: crypto.randomUUID(),
        title: action.title.trim(),
        cost: action.cost,
        requested: false,
      });
      break;
    case 'redeem':
    case 'fulfil':
    case 'remove':
    case 'cancel': {
      const wish = b.wishes.find((w) => w.id === action.id);
      ok(wish);
      if (action.type === 'remove') {
        ok(!wish.requested);
        b.wishes = b.wishes.filter((w) => w !== wish);
      } else if (action.type === 'redeem') {
        ok(!wish.requested && b.points >= wish.cost);
        b.points -= wish.cost;
        wish.requested = true;
      } else {
        ok(wish.requested);
        if (action.type === 'cancel') b.points += wish.cost;
        wish.requested = false;
      }
      break;
    }
    case 'preset':
      ok(
        Number.isInteger(action.focus) &&
          action.focus >= 1 &&
          action.focus <= 90 &&
          Number.isInteger(action.rest) &&
          action.rest >= 1 &&
          action.rest <= 30,
      );
      b.preset = { id: crypto.randomUUID(), focus: action.focus, rest: action.rest };
      break;
    default:
      throw Error('未知操作');
  }
  return b;
}

export async function familyRequest<T = void>(body?: object): Promise<T> {
  const res = await fetch(
    '/api/family',
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { cache: 'no-store' },
  );
  if (!res.ok) throw Error((await res.json().catch(() => null))?.error || '家庭服务暂时不可用');
  return res.json();
}
