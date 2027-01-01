'use client';

import { Members, RecentActivity } from './Members';
import { HomeControls, ChildPassword } from '@/components/auth/HomeAccount';
import { GuestTasks } from '@/components/auth/GuestTasks';
import Link from 'next/link';
import { useState, useEffect, useCallback } from 'react';
import { ArrowLeft, BookOpenCheck, RefreshCw, Users, Star, Gift, Timer } from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { LoginHandoverDialog } from '@/components/auth/LoginHandoverDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AddTaskDialog } from '@/components/AddTaskDialog';
import { familyRequest, requestNames, type FamilyAction, type FamilyData, type Member } from '@/lib/family';
import { SyncService } from '@/lib/sync-service';
import { localDay } from '@/lib/day';
import { TaskStatus } from '@/lib/types';

const card = 'rounded-[24px] bg-card p-5 shadow-soft ring-1 ring-border/60 space-y-4';
const labels: Record<string, string> = {
  PENDING: '待开始',
  PAUSED: '已暂停',
  RUNNING: '专注中',
  COMPLETED: '已完成',
};

export default function FamilyPage() {
  const { user, status, homeOrigin, space } = useAuth();
  const [login, setLogin] = useState(false);
  const [code, setCode] = useState('');
  const [data, setData] = useState<FamilyData>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const uid = user?.uid;
  const refresh = useCallback(async () => {
    if (!uid) return;
    try {
      const result = await familyRequest<FamilyData>();
      if (
        space &&
        (space.learners.length !== result.children.length ||
          space.learners.some((c) => !result.children.some((m) => m.childId === c.childId)))
      ) {
        window.location.reload();
        return;
      }
      setData(result);
    } catch {
      setError('暂时无法读取家庭清单，请检查连接并刷新。');
    }
  }, [uid, space]);
  useEffect(() => {
    let active = true;
    const update = () => {
      if (active && !document.hidden) void refresh();
    };
    void Promise.resolve().then(update);
    const id = setInterval(update, 12000);
    document.addEventListener('visibilitychange', update);
    return () => {
      active = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', update);
    };
  }, [refresh]);
  async function send(body: object) {
    if (busy || !uid) return false;
    setError('');
    setBusy(true);
    try {
      await familyRequest({ account: uid, ...body });
      if (space?.selected && 'action' in body) await SyncService.pullHome(uid);
      await refresh();
      setCode('');
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请重试');
      await refresh();
      return false;
    } finally {
      setBusy(false);
    }
  }
  function member(m: Member, parent: boolean) {
    const act = (action: FamilyAction) => send({ action, childId: m.childId, revision: m.revision });
    const unlink = () => {
      const message = homeOrigin
        ? '解除你与 ' + m.name + ' 的关联？你将无法再查看这份书桌。其他家长和孩子的学习记录、积分及愿望会保留。'
        : '解除后将删除这个家庭的共享清单、未接收作业、积分和愿望。设备上已接收的作业会保留。';
      if (confirm(message))
        void send({ type: 'unlink', childId: m.childId });
    };
    return <MemberPanel key={m.childId} member={m} parent={parent} act={act} unlink={unlink} busy={busy} />;
  }
  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-12">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/desk"
          className="inline-flex min-h-11 items-center gap-2 font-bold text-primary-strong"
        >
          <ArrowLeft size={18} />
          回书桌
        </Link>
        {uid && (
          <Button
            variant="outline"
            onClick={() => {
              setError('');
              void refresh();
            }}
          >
            <RefreshCw />
            刷新
          </Button>
        )}
      </header>
      <h1 className="flex items-center gap-3 text-3xl font-extrabold">
        <Users className="text-primary" />
        {space ? '家庭管理' : '家庭协作'}
      </h1>
      {error && (
        <p role="alert" className="rounded-xl bg-destructive-soft p-3 text-destructive">
          {error}
        </p>
      )}
      {status === 'loading' ? (
        '正在读取账号…'
      ) : !uid ? (
        <section className={card}>
          <h2 className="text-xl font-bold">和家人一起安排今天</h2>
          {homeOrigin ? (
            <>
              <p className="text-muted-foreground">
                首次使用由家长创建家庭，再给孩子开通书桌。已有账号可直接登录，访客作业会单独保留。
              </p>
              {homeOrigin === window.location.origin ? (
                <Button className="min-h-12" onClick={() => setLogin(true)}>
                  家庭登录
                </Button>
              ) : (
                <a
                  className="inline-flex items-center bg-primary text-white font-semibold min-h-12 rounded-xl px-5"
                  href={homeOrigin + '/family'}
                >
                  打开家庭登录
                </a>
              )}
              <GuestTasks />
            </>
          ) : (
            <>
              <p>
                孩子可以直接在 iPad
                书桌上拍照、粘贴备忘录和计时。需要跨设备协作时，孩子和家长分别登录自己的账号，再用配对码关联。
              </p>
              <Button onClick={() => setLogin(true)}>登录并配对</Button>
            </>
          )}
          <LoginHandoverDialog open={login} onOpenChange={setLogin} />
        </section>
      ) : !data ? (
        '正在读取家庭…'
      ) : (
        <>
          {homeOrigin && <HomeControls refresh={refresh} directory={data.directory} />}
          {data.directory && (
            <Members directory={data.directory} uid={uid} busy={busy} send={send} />
          )}
          {data.own && member(data.own, false)}
          {data.children
            .filter((m) => !space || m.childId === space.selected?.childId)
            .map((m) => member(m, true))}
          {(homeOrigin ? user?.role === 'HOME_CHILD' : !data.own && !data.children.length) && (
            <section className={card}>
              <h2 className="text-lg font-bold">{data.own ? '关联另一位家长' : '我是孩子 · 关联家长'}</h2>
              <p className="text-sm leading-6 text-muted-foreground">
                {homeOrigin
                  ? '只把配对码交给家长。已有家庭账号的家长关联后可以查看学习记录和洞察，共同管理作业。每位家长需要单独的配对码。'
                  : '请只把配对码交给家长。关联后书桌共享当天的作业、状态、用时和求助信息。'}
              </p>
              {data.invite ? (
                <div>
                  <p className="select-all rounded-xl bg-primary-soft p-3 text-center font-mono text-lg font-bold tracking-wider text-primary-strong">
                    {data.invite}
                  </p>
                  <p className="mt-2 text-sm">10 分钟内有效，家长输入后回书桌即可。</p>
                  <Button variant="ghost" onClick={() => send({ type: homeOrigin ? 'cancelInvite' : 'unlink', childId: uid })}>
                    取消配对码
                  </Button>
                </div>
              ) : (
                <Button disabled={busy} onClick={() => send({ type: 'invite' })}>
                  生成一次性配对码
                </Button>
              )}
            </section>
          )}
          {(!homeOrigin || user?.role === 'HOME_PARENT') && !data.own && (
            <section className={card}>
              <h2 className="text-lg font-bold">
                {homeOrigin ? '关联已有书桌' : '我是家长 · 连接孩子的书桌'}
              </h2>
              <div className="flex flex-wrap gap-2">
                <Input
                  className="h-12 min-w-40 flex-1 text-base"
                  aria-label="孩子的配对码"
                  placeholder="输入孩子设备上的配对码"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s/g, ''))}
                />
                <Button
                  className="h-12"
                  disabled={busy || code.length !== 16}
                  onClick={() => send({ type: 'join', code })}
                >
                  关联书桌
                </Button>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function MemberPanel({
  member: m,
  parent,
  act,
  unlink,
  busy,
}: {
  member: Member;
  parent: boolean;
  act: (a: FamilyAction) => Promise<boolean>;
  unlink: () => void;
  busy: boolean;
}) {
  const [title, setTitle] = useState(''),
    [cost, setCost] = useState(5);
  const { homeOrigin, space } = useAuth();
  const b = m.board;
  const [focus, setFocus] = useState(b.preset?.focus ?? 25),
    [rest, setRest] = useState(b.preset?.rest ?? 5);
  const done = b.tasks.filter((t) => t.status === TaskStatus.COMPLETED).length;
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="break-all text-xl font-bold">{parent ? m.name + '的书桌' : '已关联 · ' + m.name}</h2>
        {(parent || !homeOrigin) && (
          <Button variant="ghost" onClick={unlink} disabled={busy}>
            解除关联
          </Button>
        )}
      </div>
      {parent && !!m.guardians?.length && (
        <p className="break-all text-sm text-muted-foreground">已关联家长 · {m.guardians.map(g => g.name).join('、')}</p>
      )}
      {parent && m.username && <ChildPassword username={m.username} id={m.childId} />}
      {parent && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-bold">
              {b.day === localDay() ? '今天' : b.day || '等待孩子打开书桌'} · 完成 {done}/{b.tasks.length}
            </h3>
            {space ? (
              <Link className="font-semibold text-primary-strong py-3" href="/">
                管理今日作业 →
              </Link>
            ) : (
              <AddTaskDialog
                inline
                assign={async (rows) => {
                  if (!(await act({ type: 'assign', day: localDay(), rows })))
                    throw Error('发送失败，请刷新后再试');
                }}
              />
            )}
          </div>
          {!!b.pending.length && (
            <p className="rounded-xl bg-primary-soft p-3 text-primary-strong">
              已发送 {b.pending.reduce((n, a) => n + a.rows.length, 0)} 项，等待孩子打开书桌接收
            </p>
          )}
          <div className="divide-y divide-border">
            {b.tasks
              .filter((t) => !space || t.request || t.status === TaskStatus.COMPLETED)
              .map((t) => (
                <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-32 flex-1 break-words">
                    <strong>{t.title}</strong>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t.signed ? '已确认' : t.request ? requestNames[t.request.kind] : labels[t.status]} ·
                      已用 {t.minutes} 分钟
                    </p>
                  </div>
                  {t.request && (
                    <Button
                      className="min-h-11"
                      disabled={busy || b.resolved.includes(t.request.id)}
                      onClick={() => act({ type: 'resolve', id: t.request!.id })}
                    >
                      <BookOpenCheck />
                      {b.resolved.includes(t.request.id)
                        ? '已回应'
                        : t.request.kind === 'help'
                          ? '已帮助'
                          : t.request.kind === 'sign'
                            ? '已签字'
                            : '检查通过'}
                    </Button>
                  )}
                  {t.status === TaskStatus.COMPLETED && (
                    <Button
                      variant="outline"
                      className="min-h-11"
                      disabled={busy || b.granted.includes(t.id)}
                      onClick={() => act({ type: 'point', id: t.id })}
                    >
                      <Star />
                      {b.granted.includes(t.id) ? '已鼓励' : '奖励 1 分'}
                    </Button>
                  )}
                </div>
              ))}
          </div>
          <details>
            <summary className="py-3 font-semibold">设置孩子的番茄钟</summary>
            <div className="flex flex-wrap items-end gap-3">
              <label>
                专注（分钟）
                <Input
                  className="mt-1 h-11 w-24"
                  type="number"
                  value={focus || ''}
                  onChange={(e) => setFocus(Number(e.target.value))}
                />
              </label>
              <label>
                休息（分钟）
                <Input
                  className="mt-1 h-11 w-24"
                  type="number"
                  value={rest || ''}
                  onChange={(e) => setRest(Number(e.target.value))}
                />
              </label>
              <Button
                className="h-11"
                disabled={busy || focus < 1 || focus > 90 || rest < 1 || rest > 30}
                onClick={() => act({ type: 'preset', focus, rest })}
              >
                <Timer />
                设为默认
              </Button>
            </div>
            {b.preset && (
              <p className="mt-2 text-sm">
                已设置 {b.preset.focus} / {b.preset.rest} 分钟，当前计时不会被中断。
              </p>
            )}
          </details>
        </>
      )}
      {m.events && <RecentActivity events={m.events} />}
      <div className="flex items-center justify-between border-t border-border pt-4">
        <h3 className="flex items-center gap-2 font-bold">
          <Gift size={20} className="text-grape-strong" />
          愿望清单
        </h3>
        <strong className="rounded-full bg-sun-soft px-3 py-1 text-sun-strong">{b.points} 积分</strong>
      </div>
      {b.wishes.map((w) => (
        <div key={w.id} className="flex flex-wrap items-center gap-2">
          <span className="min-w-28 flex-1 break-words">
            {w.title} · {w.cost} 分
          </span>
          {parent ? (
            w.requested ? (
              <Button disabled={busy} onClick={() => act({ type: 'fulfil', id: w.id })}>
                确认已兑现
              </Button>
            ) : (
              <Button variant="ghost" disabled={busy} onClick={() => act({ type: 'remove', id: w.id })}>
                移除
              </Button>
            )
          ) : (
            <Button
              disabled={busy || (!w.requested && b.points < w.cost)}
              onClick={() => act({ type: w.requested ? 'cancel' : 'redeem', id: w.id })}
            >
              {w.requested ? '等待兑现 · 取消申请' : '兑换'}
            </Button>
          )}
        </div>
      ))}
      {parent ? (
        <div className="flex flex-wrap gap-2">
          <Input
            className="h-11 min-w-32 flex-1"
            aria-label="愿望"
            placeholder="一起选周末电影"
            maxLength={50}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Input
            className="h-11 w-20"
            type="number"
            aria-label="所需积分"
            value={cost || ''}
            onChange={(e) => setCost(Number(e.target.value))}
          />
          <Button
            className="h-11"
            disabled={busy || !title.trim() || cost < 1 || cost > 999}
            onClick={async () => {
              if (await act({ type: 'wish', title, cost })) setTitle('');
            }}
          >
            添加愿望
          </Button>
        </div>
      ) : (
        !b.wishes.length && <p>和家长约定一个小愿望吧。</p>
      )}
    </section>
  );
}
