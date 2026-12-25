'use client';
import { FlexPlanner } from '@/components/FlexPlanner';
import { TaskActions, TaskHistory } from '@/components/TaskActions';
import { practiceNote } from '@/lib/task-actions';

import { useState } from 'react';
import Link from 'next/link';
import {
  AudioLines,
  BookOpen,
  Calculator,
  Check,
  ChevronLeft,
  Clock3,
  Coffee,
  Flag,
  Hand,
  Headphones,
  ListOrdered,
  Minus,
  Pause,
  Pencil,
  Play,
  Plus,
  Settings2,
  Timer,
  Users,
  ArrowUpToLine,
  Backpack,
} from 'lucide-react';
import { AddTaskDialog } from '@/components/AddTaskDialog';
import { TaskEditorSheet } from '@/components/TaskEditorSheet';
import { MarkdownViewer } from '@/components/MarkdownViewer';
import { VideoEmbed } from '@/components/VideoEmbed';
import { enableChime, useAwake } from '@/components/StudyMonitor';
import { db } from '@/lib/db';
import { TaskStatus, type Task, type TimerKind } from '@/lib/types';
import { requestNames } from '@/lib/family';
import { formatTime } from '@/lib/forecast-utils';
import { displayTime, forecast, newClock, ordered, PREF_KEY, remaining } from '@/lib/study-clock';
import { moveNext, operate, undoFinish } from '@/services/study-service';
import { DeskOptions } from './DeskOptions';
import { useDesk } from './useDesk';
import './desk.css';

const kinds: Record<TimerKind, string> = { pomodoro: '番茄钟', countdown: '倒计时', elapsed: '正计时' };
const modes = Object.keys(kinds) as TimerKind[];
const pad = (n: number) => String(n).padStart(2, '0');
const ticks = Array.from({ length: 60 }, (_, i) => (
  <path
    key={i}
    transform={'rotate(' + i * 6 + ' 120 120)'}
    stroke="currentColor"
    opacity={i % 5 ? 0.15 : 0.38}
    strokeWidth={i % 5 ? 1 : 1.5}
    d={i % 5 ? 'M120 27v4' : 'M120 27v8'}
  />
));
function Subject({ task }: { task: Task }) {
  const label = task.tags.join('') + task.title;
  const [Icon, tone] = /数学|口算/.test(label)
    ? [Calculator, 'primary']
    : /英语|朗读|跟读/.test(label)
      ? [Headphones, 'sky']
      : /书包|整理/.test(label)
        ? [Backpack, 'mint']
        : /阅读|语文|作文/.test(label)
          ? [BookOpen, 'grape']
          : [Pencil, 'sun'];
  return (
    <span className={'subject ' + tone}>
      <Icon size={22} />
    </span>
  );
}
function Dial({
  time,
  ratio,
  caption,
  status,
}: {
  time: string;
  ratio: number;
  caption: string;
  status: string;
}) {
  const progress = Math.min(1, Math.max(0, ratio));
  const length = 2 * Math.PI * 108;
  return (
    <div className="dial">
      <svg viewBox="0 0 240 240" aria-hidden="true" fill="none">
        <circle cx="120" cy="120" r="108" stroke="var(--dial-track)" strokeWidth="14" />
        {progress > 0 && (
          <circle
            cx="120"
            cy="120"
            r="108"
            stroke="var(--dial-ink)"
            strokeWidth="14"
            strokeLinecap="round"
            transform="rotate(-90 120 120)"
            strokeDasharray={progress * length + ' ' + length}
          />
        )}
        {progress > 0 && (
          <circle
            cx="120"
            cy="12"
            r="3.8"
            fill="var(--card)"
            transform={'rotate(' + progress * 360 + ' 120 120)'}
          />
        )}
        {ticks}
      </svg>
      <div>
        <strong>{caption}</strong>
        <b role="timer" className={time.length > 5 ? 'long' : ''}>
          {time}
        </b>
        <span aria-live="polite">{status}</span>
      </div>
    </div>
  );
}

export default function DeskPage() {
  const { data, now, error, setError, late, family } = useDesk();
  const [capture, setCapture] = useState<HTMLDivElement | null>(null);
  const [settings, setSettings] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [materials, setMaterials] = useState<number>();
  const [lastDone, setLastDone] = useState<number>();
  const [busy, setBusy] = useState(false);
  useAwake(!!data?.prefs.awake && !!(data.log || data.clock?.deadline));
  if (!data || !now)
    return (
      <p className="p-8" role="status">
        {error || '正在整理书桌…'}
      </p>
    );
  const { tasks, prefs, log, clock } = data;
  const junior = prefs.stage === 'junior';
  const queue = ordered(tasks);
  const done = tasks.filter((t) => t.status === TaskStatus.COMPLETED);
  const undo = done.find((t) => !t.study?.rewarded && !t.study?.signed && t.id === lastDone && now - Date.parse(t.updated_at) < 12000);
  const current =
    queue.find((t) => t.status === TaskStatus.RUNNING) ??
    queue.find((t) => t.id === clock?.taskId) ??
    queue[0];
  const active = current?.status === TaskStatus.RUNNING;
  const elapsed = log ? Math.max(0, now - Date.parse(log.startTime)) : 0;
  const spent = current ? current.act_time * 60000 + elapsed : 0;
  const timer =
    current &&
    (clock && clock.taskId === current.id && (!active || clock.logStart === log?.startTime)
      ? clock
      : newClock(current, prefs, clock, active ? 'elapsed' : undefined));
  const rest = timer?.phase === 'rest';
  const expired = timer?.phase === 'timeout';
  const running = active || (rest && !!timer.deadline);
  const pending = current?.study?.request;
  const showMaterials = !!current?.description && materials === current.id && !rest;
  const left = timer ? remaining(timer, now) : 0;
  const budget = forecast(tasks, timer, now, elapsed);
  const deadline = new Date(now);
  const [h, m] = prefs.finish.split(':').map(Number);
  deadline.setHours(h, m, 0, 0);
  const others = queue.filter((t) => t.id !== current.id);
  const over = !!current && current.est_time * 60000 <= spent && !pending;
  const run = async (op: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await op();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请重试');
    } finally {
      setBusy(false);
    }
  };
  const action = (type: Parameters<typeof operate>[1], kind?: TimerKind) => {
    if (type === 'start' && prefs.sound) enableChime();
    return run(async () => {
      await operate(current.id!, type, kind);
      if ((type === 'finish' || type === 'selfFinish') && !current.study?.sign) setLastDone(current.id);
      else if (type === 'start') setLastDone(undefined);
    });
  };
  const stage = (value: 'primary' | 'junior') =>
    run(() => db.settings.put({ key: PREF_KEY, value: { ...prefs, stage: value } }));
  const isElapsed = timer?.mode === 'elapsed';
  const round = timer?.mode === 'pomodoro';
  const startText = rest
    ? running
      ? '暂停休息'
      : '继续休息'
    : active
      ? '暂停一下'
      : expired
        ? '再加 5 分钟'
        : current?.act_time > 0
          ? '继续专注'
          : '开始专注';
  const clockLabel = rest
    ? '休息中'
    : expired
      ? '时间到了'
      : active
        ? '专注中'
        : current?.act_time > 0
          ? '已暂停'
          : '准备开始';
  const display = rest && !running ? '休息已暂停' : clockLabel;
  const summary = (
    <div className={'finish-time ' + (budget.end > deadline || over ? 'warn' : '')}>
      <Flag size={21} />
      <div>
        <strong>{over ? '已到估时，还需要几分钟？' : '预计 ' + formatTime(budget.end) + ' 收尾'}</strong>
        <small>
          {over
            ? '可以加时，或做完后点完成'
            : '作业约 ' +
              Math.ceil(budget.work / 60000) +
              ' 分钟' +
              (budget.breaks ? ' · 休息约 ' + Math.ceil(budget.breaks / 60000) + ' 分钟' : '')}
        </small>
      </div>
    </div>
  );
  return (
    <div
      className={
        'pace-desk ' +
        (junior ? 'junior' : 'primary') +
        (active ? ' running' : '') +
        (rest ? ' resting' : '') +
        (showMaterials ? ' materials' : '')
      }
    >
      <header className="desk-bar">
        <div className="desk-group">
          <Link
            href="/"
            aria-label="返回今天"
            className="desk-brand"
            aria-disabled={busy}
            onClick={(e) => {
              if (busy) e.preventDefault();
            }}
          >
            <ChevronLeft size={20} />
            <span>
              <AudioLines />
            </span>
            <b>Pace</b>
          </Link>
          <div className="stages">
            <button aria-pressed={!junior} onClick={() => stage('primary')}>
              小学
            </button>
            <button aria-pressed={junior} onClick={() => stage('junior')}>
              初中
            </button>
          </div>
        </div>
        <time className="desk-time">
          {pad(new Date(now).getHours())}:{pad(new Date(now).getMinutes())}
        </time>
        <div className="desk-group">
          <AddTaskDialog inline welcome={capture} />
          <Link className="family-link" aria-label="家庭协作" href="/family">
            <Users size={21} />
            {family && <small>{family}</small>}
          </Link>
          <button className="desk-tool" aria-label="书桌设置" onClick={() => setSettings(true)}>
            <Settings2 size={22} />
          </button>
        </div>
      </header>
      {error && (
        <div className="desk-error" role="alert">
          {error}
          <button onClick={() => setError('')}>知道了</button>
        </div>
      )}
      {!current ? (
        <section className="desk-empty">
          <div className="empty-mark">{done.length ? <Check size={50} /> : <ListOrdered size={50} />}</div>
          <h1>{late ? '晚安，今天辛苦了' : done.length ? '今天的作业完成了！' : '今天要做什么？'}</h1>
          <p>
            {done.length || data.previousMinutes
              ? '完成 ' +
                done.length +
                ' 项 · 在家专注 ' +
                Math.round(
                  data.previousMinutes +
                    done.filter((t) => !t.is_school_done).reduce((n, t) => n + t.act_time, 0),
                ) +
                ' 分钟'
              : '拍下手写的作业清单，或从备忘录粘贴。'}
          </p>
          {!tasks.length && <div className="max-w-full" ref={setCapture} />}
          {done.some((t) => t.study?.request?.kind === 'sign') && (
            <p className="text-sun-strong">
              作业已完成，还有 {done.filter((t) => t.study?.request?.kind === 'sign').length} 项待签字
            </p>
          )}
          <FlexPlanner mode="empty" junior={junior} />
          <TaskHistory desk />
          {done.length > 0 && <Link href="/insights">看看时间都用在哪儿了 →</Link>}
        </section>
      ) : (
        <div className="desk-grid">
          <section className="desk-focus" aria-label="当前作业">
            <div className="focus-heading">
              <div className="focus-meta">
                {rest ? (
                  <>
                    <Coffee size={19} />第 {timer.round} 轮完成
                  </>
                ) : (
                  <>
                    <BookOpen size={18} />
                    {current.tags[0] || '当前作业'}
                    {current.study?.sign ? ' · 需签字' : ''}
                    {practiceNote(current) && ' · ' + practiceNote(current)}
                  </>
                )}
              </div>
              <h1>{rest ? '起来活动一下吧' : current.title}</h1>
              {rest && <p>休息后继续 · {current.title}</p>}
              {pending && (
                <p className="text-sun-strong">
                  {requestNames[pending.kind]} ·{' '}
                  {pending.kind === 'sign' ? '作业可以先完成，签字另记' : '可以自己检查，也可以请人帮忙'}
                </p>
              )}
            </div>
            <Dial
              caption={round ? '番茄钟 · 第 ' + timer.round + ' 轮' : kinds[timer.mode]}
              status={display}
              time={displayTime(isElapsed ? Math.floor(spent / 1000) * 1000 : left)}
              ratio={isElapsed ? spent / Math.max(1, current.est_time * 60000) : left / timer.duration}
            />
            {!running && !rest && !pending ? (
              <div className="timer-kinds" aria-label="计时方式">
                {modes.map((k) => (
                  <button
                    key={k}
                    aria-pressed={timer.mode === k}
                    disabled={busy}
                    onClick={() => {
                      if (k !== timer.mode) void action('mode', k);
                    }}
                  >
                    {kinds[k]}
                  </button>
                ))}
              </div>
            ) : (
              <div className="round-rule">
                {round ? (
                  <>
                    <Timer size={17} />
                    专注 {timer.focus} 分钟 <Coffee size={17} />
                    休息 {timer.rest} 分钟
                  </>
                ) : (
                  <>
                    <Clock3 size={17} />
                    本项预计 {current.est_time} 分钟
                  </>
                )}
              </div>
            )}
            <div className="desk-actions">
              {pending ? (
                <>
                  <button className="go" disabled={busy} onClick={() => action('cancelRequest')}>
                    返回作业
                  </button>
                  <button className="finish" disabled={busy} onClick={() => action('selfFinish')}>
                    {pending.kind === 'sign' ? '作业先完成' : '我已检查完'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="go"
                    disabled={busy}
                    onClick={() => action(running ? 'pause' : expired ? 'extra' : 'start')}
                  >
                    {running ? <Pause /> : expired ? <Plus /> : <Play />}
                    {startText}
                  </button>
                  <button
                    className="finish"
                    disabled={busy}
                    onClick={() => action(rest ? 'skip' : 'finish')}
                  >
                    <Check />
                    {rest
                      ? '结束休息'
                      : current.study?.sign
                        ? '请家长签字'
                        : junior
                          ? '完成任务'
                          : '我做完了'}
                  </button>
                </>
              )}
            </div>
            <div className="desk-tools">
              {!active && !rest && <TaskActions task={current} />}
              {current.description && !rest && (
                <button onClick={() => setMaterials(showMaterials ? undefined : current.id)}>
                  {showMaterials ? <ListOrdered /> : <BookOpen />}
                  {showMaterials ? '看计划' : '看资料'}
                </button>
              )}
              {!rest && !pending && (
                <>
                  <button onClick={() => action('help')} disabled={busy}>
                    <Hand />
                    {junior ? '需要帮助' : '我卡住了'}
                  </button>
                  {!expired && !junior && (
                    <button onClick={() => action('extra')} disabled={busy}>
                      <Plus />加 5 分钟
                    </button>
                  )}
                  {!active && (
                    <button onClick={() => action('check')} disabled={busy}>
                      <Check />
                      请检查
                    </button>
                  )}
                </>
              )}
            </div>
          </section>
          {showMaterials ? (
            <aside className="desk-plan">
              <h2>作业资料</h2>
              <div className="overflow-y-auto">
                <VideoEmbed text={current.description} />
                <MarkdownViewer content={current.description!} />
              </div>
            </aside>
          ) : (
            <aside className="desk-plan">
              <header>
                <h2>{junior ? '今晚计划' : '接下来做什么？'}</h2>
                <span>
                  完成 {done.length}/{tasks.length}
                </span>
              </header>
              {!active && !rest && <FlexPlanner mode="desk" junior={junior} />}
              <div className="desk-list">
                {[current, ...others].map((t, i) => {
                  const req = t.study?.request;
                  const chosen = i === 1 && !req;
                  const disabled = busy || active || rest;
                  return (
                    <div
                      key={t.id}
                      className={'desk-item ' + (!i ? 'selected' : chosen && !junior ? 'chosen' : '')}
                    >
                      <button
                        className="task-name"
                        disabled={i === 0 ? active || rest : disabled && (junior || !!req || busy)}
                        aria-label={(i ? (active || rest ? '下一项做' : '切换到') : '编辑') + t.title}
                        onClick={() =>
                          !i
                            ? setEditing(t)
                            : active || rest
                              ? run(() => moveNext(t.id!, current.id!))
                              : run(() => operate(t.id!, 'select'))
                        }
                      >
                        <Subject task={t} />
                        <span>
                          <b>{t.title}</b>
                          <small>
                            {req
                              ? requestNames[req.kind]
                              : i === 0
                                ? '已用 ' + Math.floor(spent / 60000) + ' / ' + t.est_time + ' 分钟'
                                : t.est_time + ' 分钟' + (t.study?.sign ? ' · 需签字' : '')}
                            {t.study?.extraOf != null && ' · 额外练习'}
                          </small>
                        </span>
                      </button>
                      {!i ? (
                        <span className="desk-tag">{rest ? '待续' : '当前'}</span>
                      ) : req ? (
                        <button
                          className="next"
                          disabled={disabled}
                          onClick={() => run(() => operate(t.id!, 'select'))}
                        >
                          查看
                        </button>
                      ) : chosen ? (
                        <span className="desk-tag">下一项</span>
                      ) : (
                        <button
                          className="next"
                          disabled={busy}
                          onClick={() => run(() => moveNext(t.id!, current.id!))}
                        >
                          <ArrowUpToLine size={16} />
                          {junior ? '下一项做' : '下个做'}
                        </button>
                      )}
                    </div>
                  );
                })}
                {done.length > 0 && (
                  <details>
                    <summary>已完成 {done.length} 项</summary>
                    {done.map((t) => (
                      <div key={t.id} className="done-row flex-wrap">
                        <Check size={17} />
                        {t.title}
                        {t.study?.extraOf != null && ' · 额外练习'}
                        {t.study?.signed ? ' · 已确认' : t.is_school_done ? ' · 校内完成' : ''}
                        <TaskActions task={t}/>
                      </div>
                    ))}
                  </details>
                )}
                {!active && !rest && <TaskHistory desk />}
              </div>
              {junior && !rest && (
                <div className="estimate">
                  <button
                    aria-label="估时减少 5 分钟"
                    disabled={current.est_time <= 5 || busy}
                    onClick={() => action('less')}
                  >
                    <Minus />
                  </button>
                  <span>
                    本项估时 <b>{current.est_time}</b> 分钟
                  </span>
                  <button aria-label="估时增加 5 分钟" disabled={busy} onClick={() => action('extra')}>
                    <Plus />
                  </button>
                </div>
              )}
              {summary}
            </aside>
          )}
        </div>
      )}
      <footer className="desk-foot">
        <span>
          <Flag size={17} />
          约好 {prefs.finish} 收尾
        </span>
        {undo && (
          <button
            className="font-bold text-primary-strong"
            onClick={() =>
              run(async () => {
                await undoFinish(undo.id!);
                setLastDone(undefined);
              })
            }
          >
            已完成 · 撤销
          </button>
        )}
        {running && <span>{rest ? '休息不计入作业用时' : '计时中 · 暂停后可切换作业'}</span>}
        {current && !undo && !running && !rest && (
          <span>
            {round ? '专注 ' + timer.focus + ' 分钟 · 休息 ' + timer.rest + ' 分钟' : kinds[timer.mode]}
          </span>
        )}
      </footer>
      {settings && <DeskOptions prefs={prefs} close={() => setSettings(false)} />}
      <TaskEditorSheet
        task={editing}
        open={!!editing}
        onOpenChange={(v) => {
          if (!v) setEditing(null);
        }}
        onSaved={() => setEditing(null)}
      />
    </div>
  );
}
