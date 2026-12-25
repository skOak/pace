import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';
import { homeOriginFor } from '@/lib/home-origin';
import { GET, POST } from '@/app/api/auth/home/route';
import { passwordHash, passwordMatches, usernameOf, validSetupCode, readSession } from '@/lib/home-auth';
import { db, openAccountDatabase } from '@/lib/db';
import { SyncService } from '@/lib/sync-service';
import { TaskService } from '@/services/task-service';
import { changeBoard, blankBoard } from '@/lib/family';
import { parseHomework } from '@/lib/homework';
import { localDay } from '@/lib/day';
import { receive } from '@/services/family-service';

const mocks = vi.hoisted(() => ({ find: vi.fn(), session: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ default: { homeAccount: { findUnique: mocks.find } } }));
vi.mock('@/lib/verificationStore', () => ({ redis: { get: mocks.session } }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  SyncService.setAccount(null);
});

describe('家庭账号', () => {
  it('默认公网部署不暴露家庭初始化或登录', async () => {
    vi.stubEnv('PACE_DEPLOYMENT', undefined);
    expect((await GET()).status).toBe(404);
    expect((await POST(new Request('http://localhost/api/auth/home', { method: 'POST' }))).status).toBe(
      404,
    );
    expect(mocks.find).not.toHaveBeenCalled();
  });
  it('阻止非本机入口、跨站修改、后台和邮箱登录，不影响公网版', () => {
    const origin = 'http://192.168.0.10:3170';
    const host = new URL(origin).host;
    function request(path: string, source = origin, via = host) {
      return new NextRequest(origin + path, { method: 'POST', headers: { origin: source, host: via } });
    }
    vi.stubEnv('PACE_DEPLOYMENT', 'home');
    vi.stubEnv('PACE_HOME_ORIGIN', origin);
    expect(proxy(request('/api/admin/config')).status).toBe(404);
    expect(proxy(request('/api/auth/login')).status).toBe(404);
    expect(proxy(request('/api/family', origin, 'localhost')).status).toBe(403);
    expect(proxy(request('/api/sync/push', 'http://other.invalid')).status).toBe(403);
    expect(proxy(request('/api/auth/home')).status).toBe(200);
    vi.stubEnv('PACE_DEPLOYMENT', 'public');
    expect(proxy(request('/api/auth/login')).status).toBe(200);
  });
  it('初始化码缺失时拒绝申请，允许分组录入，规范化账号', () => {
    vi.stubEnv('PACE_SETUP_CODE', undefined);
    expect(validSetupCode('')).toBe(false);
    vi.stubEnv('PACE_SETUP_CODE', '0123456789ABCDFF');
    expect(validSetupCode('0123 4567-89ab-cdff')).toBe(true);
    expect(validSetupCode('0123 4567-89ab-cdef')).toBe(false);
    expect(usernameOf('　张同学Ａ2 ')).toBe('张同学a2');
    expect(usernameOf('a@home.invalid')).toBe('');
    expect(usernameOf({})).toBe('');
  });
  it('私网只接受已配置的地址，跨入口提交、错误端口和伪造转发头均无效', async () => {
    const lan = 'http://192.168.0.10:3170';
    const tail = 'http://100.100.10.10:3170';
    vi.stubEnv('PACE_DEPLOYMENT', 'home');
    vi.stubEnv('PACE_HOME_ORIGIN', lan);
    vi.stubEnv('PACE_TAILSCALE_ORIGIN', undefined);
    const host = (url: string) => new URL(url).host;
    const request = (url: string, origin: string, path = '/api/auth/home') =>
      new NextRequest(url + path, {
        method: 'POST',
        headers: { host: host(url), origin, 'content-type': 'application/json', 'x-forwarded-host': host(tail) },
        body: '{}',
      });
    expect(proxy(request(tail, tail)).status).toBe(403);
    vi.stubEnv('PACE_TAILSCALE_ORIGIN', tail);
    for (const origin of [lan, tail]) {
      expect(homeOriginFor(host(origin))).toBe(origin);
      for (const path of ['/api/auth/home', '/api/family', '/api/sync/push', '/api/auth/logout']) {
        expect(proxy(request(origin, origin, path)).status).toBe(200);
        expect(proxy(request(origin, origin === lan ? tail : lan, path)).status).toBe(403);
      }
      // Valid origin reaches body validation, without reading or writing accounts.
      expect((await POST(request(origin, origin))).status).toBe(400);
    }
    expect((await POST(request(tail, lan))).status).toBe(403);
    expect(proxy(request('http://100.100.10.10:9999', tail)).status).toBe(403);
    expect(proxy(request('http://100.100.10.11:3170', tail)).status).toBe(403);
    expect(proxy(request(tail, '')).status).toBe(403);
    expect(homeOriginFor('127.0.0.1:3170')).toBeUndefined();
    vi.stubEnv('PACE_TAILSCALE_ORIGIN', 'https://100.100.10.10:3170');
    expect(homeOriginFor(host(tail))).toBeUndefined();
  });
  it('同一密码的存储值各不相同，错误密码或缺失账号均无法通过验证', async () => {
    const password = '孩子的临时测试口令123';
    const hash = await passwordHash(password);
    expect(hash).not.toContain(password);
    expect(await passwordHash(password)).not.toBe(hash);
    expect(await passwordMatches(password, hash)).toBe(true);
    expect(await passwordMatches('wrong', hash)).toBe(false);
    expect(await passwordMatches(password)).toBe(false);
  });
  it('密码版本改变后已有设备必须重新登录', async () => {
    const token = 'home.' + 'f'.repeat(64);
    mocks.session.mockResolvedValue(JSON.stringify({ userId: 'kid', version: 1 }));
    mocks.find.mockResolvedValue({ username: 'kid', user: { role: 'HOME_CHILD' }, version: 1 });
    expect((await readSession(token))?.uid).toBe('kid');
    mocks.find.mockResolvedValue({ username: 'kid', user: { role: 'HOME_CHILD' }, version: 2 });
    expect(await readSession(token)).toBeNull();
    expect(await readSession('invalid')).toBeNull();
  });
});

describe('书桌同步', () => {
  it('登录和切换孩子不混入访客或另一位孩子的记录', async () => {
    const guest = db.name;
    await TaskService.create({ title: '访客' });
    openAccountDatabase('first');
    expect(db.name).not.toBe(guest);
    expect(await db.tasks.count()).toBe(0);
    await TaskService.create({ title: '我的' });
    openAccountDatabase('second');
    expect(await db.tasks.count()).toBe(0);
    openAccountDatabase('first');
    expect((await db.tasks.toArray()).map((t) => t.title)).toEqual(['我的']);
  });
  it('新设备已有家长发来的作业时，重复接收不会再次创建', async () => {
    openAccountDatabase('delivery');
    const board = changeBoard(
      blankBoard(),
      { type: 'assign', day: localDay(), rows: parseHomework('口算\n朗读') },
      'parent',
    );
    const member = { childId: 'delivery', revision: 1, name: '家长', board };
    await receive(member);
    await db.settings.clear();
    await receive(member);
    expect(await db.tasks.count()).toBe(2);
  });
  it('有本地修改时跳过下行覆盖，明确恢复后同时保存备份并取回服务器版本', async () => {
    openAccountDatabase('revision');
    SyncService.setAccount('revision', true);
    await TaskService.create({ title: '未上传' });
    await db.sync_queue.add({
      table: 'tasks',
      action: 'create',
      recordId: 1,
      owner: 'revision',
      created_at: new Date().toISOString(),
    });
    const data = {
      tasks: [],
      execution_logs: [],
      daily_anchors: [],
      habit_templates: [],
      goals: [],
      goal_comments: [],
    };
    const fetch = vi.fn().mockResolvedValue(Response.json({ userId: 'revision', revision: 4, data }));
    vi.stubGlobal('fetch', fetch);
    await SyncService.pullHome('revision');
    expect(fetch).not.toHaveBeenCalled();
    expect(await db.tasks.count()).toBe(1);
    await SyncService.pullHome('revision', true);
    expect(await db.tasks.count()).toBe(0);
    expect(await db.sync_queue.count()).toBe(0);
    expect((await db.settings.get('home-revision'))?.value).toBe(4);
    const backup = await db.settings.where('key').startsWith('home-recovery:').first();
    expect(backup?.value.tasks[0].title).toBe('未上传');
    expect(backup?.value.pending).toHaveLength(1);
  });
});
