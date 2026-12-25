'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { openAccountDatabase, db, managedChild } from '@/lib/db';
import { SyncService } from '@/lib/sync-service';
import { SettingsService } from '@/services/settings-service';
import { familyRequest, type FamilyData } from '@/lib/family';
import { AuthContext, type User, type Learner } from './AuthProvider';

export function reopenHome() {
  try {
    localStorage.setItem('pace-home-session', String(Date.now()));
  } catch {
    /* tabs also check on focus */
  }
  window.location.reload();
}

async function currentUser() {
  const res = await fetch('/api/auth/me', { cache: 'no-store' });
  if (res.status === 401) return null;
  if (!res.ok) throw Error('无法连接家庭账号');
  const payload = await res.json();
  return payload.user as User;
}

const selectionKey = (uid: string) => 'pace-learner:' + uid;
async function learnersForParent(): Promise<Learner[]> {
  const { children } = await familyRequest<FamilyData>();
  return children
    .map(({ childId, name, username }) => ({ childId, name, username }))
    .sort((a, b) => a.childId.localeCompare(b.childId));
}

async function start(origin: string) {
  if (window.location.origin !== origin) return null;
  const user = await currentUser();
  if (!user) return null;
  const learners = user.role === 'HOME_PARENT' ? await learnersForParent() : [];
  const selected =
    learners.find((c) => c.childId === localStorage.getItem(selectionKey(user.uid))) ?? learners[0];
  if (selected) localStorage.setItem(selectionKey(user.uid), selected.childId);
  openAccountDatabase(user.uid, selected?.childId);
  await SyncService.pullHome(user.uid);
  await SettingsService.setProfile(user.nickname, user.avatar);
  SyncService.bootstrapSyncHooks();
  SyncService.setAccount(user.uid, true);
  return { user, learners };
}

let initializing: ReturnType<typeof start> | undefined;
export function HomeProvider({ children, origin }: { children: ReactNode; origin: string }) {
  const [user, setUser] = useState<User | null>();
  const [learners, setLearners] = useState<Learner[]>([]);
  const [warning, setWarning] = useState('');
  const retry = () => window.location.reload();
  useEffect(() => {
    let active = true;
    initializing ??= start(origin);
    initializing
      .then((u) => {
        if (active) {
          setLearners(u?.learners ?? []);
          setUser(u?.user ?? null);
        }
      })
      .catch(() => {
        if (active) setWarning('家庭服务暂时无法连接，设备上的数据仍然保留。');
      });
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'pace-home-session') retry();
    };
    const conflict = () => setWarning('同一账号在另一台设备上有新修改。同步已暂停，本机修改仍保留。');
    window.addEventListener('storage', onStorage);
    window.addEventListener('pace_force_logout', retry);
    window.addEventListener('pace_access_revoked', retry);
    window.addEventListener('pace_sync_conflict', conflict);
    return () => {
      active = false;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pace_force_logout', retry);
      window.removeEventListener('pace_access_revoked', retry);
      window.removeEventListener('pace_sync_conflict', conflict);
    };
  }, [origin]);
  useEffect(() => {
    if (!user) return;
    let running = false;
    const update = async () => {
      if (running || document.hidden) return;
      running = true;
      try {
        const session = await currentUser();
        if (session?.uid !== user.uid) return retry();
        if (session.role === 'HOME_PARENT') {
          const current = await learnersForParent();
          if (managedChild ? !current.some((c) => c.childId === managedChild) : current.length > 0)
            return retry();
          setLearners((previous) =>
            JSON.stringify(current) === JSON.stringify(previous) ? previous : current,
          );
        }
        await SyncService.pullHome(user.uid);
      } catch {
        /* keep the current account's offline queue and retry */
      } finally {
        running = false;
      }
    };
    const timer = setInterval(update, 6500);
    window.addEventListener('online', update);
    window.addEventListener('pageshow', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', update);
      window.removeEventListener('pageshow', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [user]);
  if (user === undefined)
    return (
      <main className="m-auto p-6 text-center font-semibold">
        {warning || '正在打开 Pace…'}
        {warning && (
          <button onClick={retry} className="block m-auto mt-4 text-primary">
            重新连接
          </button>
        )}
      </main>
    );
  const recover = async () => {
    if (
      !user ||
      !confirm(
        '把本机数据另存为备份，再用 Mac 上的版本恢复同步？本机未同步的修改不会合并。可在「家庭」页下载备份。',
      )
    )
      return;
    try {
      await SyncService.pullHome(user.uid, true);
      retry();
    } catch {
      setWarning('恢复失败，本机数据仍保留。请检查网络后再试。');
    }
  };
  const select = async (id: string) => {
    if (!user || !learners.some((c) => c.childId === id) || id === managedChild) return;
    await SyncService.flush();
    if (await db.sync_queue.count()) {
      alert('当前书桌还有修改未同步，请稍后再切换。');
      return;
    }
    localStorage.setItem(selectionKey(user.uid), id);
    // Reload to dispose of every subscription, editor and queue for this child.
    if (window.location.pathname.startsWith('/goals/')) window.location.assign('/goals');
    else retry();
  };
  const logout = async () => {
    await SyncService.flush();
    const res = await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null);
    if (!res?.ok) {
      alert('退出失败，请检查网络后重试');
      return;
    }
    SyncService.setAccount(null);
    reopenHome();
  };
  return (
    <AuthContext.Provider
      value={{
        user,
        status: user ? 'loggedIn' : 'anonymous',
        logout,
        homeOrigin: origin,
        space:
          user?.role === 'HOME_PARENT'
            ? { learners, selected: learners.find((c) => c.childId === managedChild), select }
            : undefined,
        refreshAuth: async () => retry(),
      }}
    >
      {warning && (
        <div
          role="alert"
          className="fixed top-2 inset-x-6 rounded-xl bg-card shadow-lift p-3 text-center text-destructive z-50"
        >
          {warning}
          <button className="ml-2 font-bold underline min-h-11" onClick={recover}>
            备份本机并使用 Mac 版本
          </button>
        </div>
      )}
      {children}
    </AuthContext.Provider>
  );
}
