import { ChevronDown, Users, History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Directory, FamilyActivity, Person } from '@/lib/family';

const display = (p: Person) => p.name === p.username ? p.name : p.name + ' @' + p.username;

export function Members({ directory, uid, busy, send }: {
  directory: Directory;
  uid: string;
  busy: boolean;
  send: (body: object) => Promise<boolean>;
}) {
  return (
    <section className="rounded-[24px] bg-card p-5 shadow-soft ring-1 ring-border/60">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <Users size={20} className="text-primary" />家庭成员
        <span className="ml-auto text-sm font-normal text-muted-foreground">
          {directory.parents.length} 位家长 · {directory.children.length} 位孩子
        </span>
      </h2>
      <p className="mt-1 mb-3 text-sm leading-6 text-muted-foreground">
        点开家长调整关联。已关联的家长可以共同安排作业、检查和奖励积分。
      </p>
      <div className="divide-y divide-border">
        {directory.parents.map(parent => {
          const linked = directory.children.filter(c => c.parentIds.includes(parent.uid));
          return (
            <details key={parent.uid} className="group">
              <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-3">
                <div className="min-w-0 flex-1 break-all">
                  <strong>{display(parent)}</strong>
                  {uid === parent.uid && <small className="ml-2 text-primary-strong">我 · 管理员</small>}
                  <div className="mt-1 text-sm text-muted-foreground">
                    {linked.length ? linked.map(c => c.name).join('、') : '暂未关联孩子'}
                  </div>
                </div>
                <ChevronDown size={19} className="shrink-0 text-muted-foreground group-open:rotate-180" />
              </summary>
              <div className="mb-3 divide-y divide-border rounded-2xl bg-muted/50 px-3">
                {!directory.children.length && <p className="py-3 text-sm">先在上方添加孩子。</p>}
                {directory.children.map(child => {
                  const active = child.parentIds.includes(parent.uid);
                  const label = active ? '解除关联' : '关联孩子';
                  return (
                    <div key={child.uid} className="flex items-center justify-between gap-2 py-2">
                      <span className="min-w-0 break-all text-sm font-semibold">{display(child)}</span>
                      <Button
                        className="min-h-11"
                        variant={active ? 'outline' : 'secondary'}
                        disabled={busy}
                        aria-label={label + ' · ' + parent.name + ' · ' + child.name}
                        onClick={() => {
                          const prompt = active
                            ? '解除 ' + display(parent) + ' 与 ' + display(child) + ' 的关联？其他家长和孩子的学习记录、积分及愿望会保留。'
                            : '允许 ' + display(parent) + ' 查看和管理 ' + display(child) + ' 的学习记录？';
                          if (confirm(prompt)) void send({
                            type: 'guardian', parentId: parent.uid, childId: child.uid, linked: !active,
                          });
                        }}
                      >
                        {label}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}

export function RecentActivity({ events }: { events: FamilyActivity[] }) {
  if (!events.length) return null;
  return (
    <details className="group border-t border-border pt-2">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-bold">
        <History size={19} className="text-primary" />最近动态
        <ChevronDown size={18} className="ml-auto text-muted-foreground group-open:rotate-180" />
      </summary>
      <ol className="max-h-72 divide-y divide-border overflow-y-auto text-sm">
        {events.map(event => (
          <li key={event.id} className="py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <strong className="break-all text-primary-strong">{display(event.actor)}</strong>
              <time className="text-xs text-muted-foreground" dateTime={event.createdAt}>
                {new Date(event.createdAt).toLocaleString('zh-CN', {
                  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
                })}
              </time>
            </div>
            <p className="mt-1 break-words">{event.action} · {event.subject}</p>
          </li>
        ))}
      </ol>
    </details>
  );
}
