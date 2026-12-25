import { db, managedChild } from './db';
import { localId } from './local-id';
import type { SyncQueueItem } from './types';
import type { Transaction } from 'dexie';
import { CLOCK_KEY } from './study-clock';
import { restoreReturnedClocks } from './returned-clock';

const homeRevision = 'home-revision';
let home = false;

// Global flag to prevent sync hooks from firing during massive downward sync operations
let isPullingCloud = false;
let installed = false;
let account: string | null = null;
let flushing: Promise<void> | undefined;

function queue(trans: Transaction, op: Omit<SyncQueueItem, 'created_at'>) {
  const entry = {
    ...op,
    ...(home ? { operationId: localId() } : {}),
    owner: account ?? undefined,
    created_at: new Date().toISOString(),
  };
  // The desk includes the queue in the same write transaction. Single-table
  // operations elsewhere must not write outside their IndexedDB scope.
  if (trans.storeNames.includes('sync_queue')) {
    trans.table('sync_queue').add(entry);
    trans.on('complete', SyncService.triggerSync);
  } else {
    trans.on('complete', () => {
      db.sync_queue.add(entry).then(SyncService.triggerSync).catch(console.error);
    });
  }
}

export const SyncService = {
  setPullingState(isPulling: boolean) {
    isPullingCloud = isPulling;
  },

  setAccount(uid: string | null, privateMode = false) {
    home = privateMode;
    account = uid;
    if (uid) SyncService.triggerSync();
  },

  // Pull only a newer, complete snapshot. Recheck the queue and revision inside
  // the write transaction so that a slow response cannot erase a local change.
  async pullHome(uid: string, recover = false, rebase = false) {
    if (recover && (flushing || account !== uid)) throw Error('同步正在进行，请稍后重试');
    if (!recover && !rebase && (await db.sync_queue.count())) {
      SyncService.triggerSync();
      return;
    }
    const previous = (await db.settings.get(homeRevision))?.value;
    const res = await fetch('/api/sync/pull-all', {
      cache: 'no-store',
      headers: {
        ...(managedChild ? { 'x-pace-child': managedChild } : {}),
        'x-pace-revision': String(recover ? -1 : (previous ?? -1)),
      },
    });
    if (res.status === 403 && managedChild) {
      window.dispatchEvent(new Event('pace_access_revoked'));
      throw Error('该书桌已解除关联');
    }
    if (res.status === 401) {
      window.dispatchEvent(new Event('pace_force_logout'));
      return;
    }
    if (!res.ok) throw Error('家庭数据暂时无法更新');
    const snapshot = await res.json();
    if (snapshot.userId !== (managedChild ?? uid)) {
      window.location.reload();
      return;
    }
    if (snapshot.unchanged) return;
    const tables = [
      'tasks',
      'execution_logs',
      'daily_anchors',
      'habit_templates',
      'goals',
      'goal_comments',
    ] as const;
    const changed = await db.transaction('rw', db.tables, async () => {
      if (
        (await db.settings.get(homeRevision))?.value !== previous ||
        (recover && (flushing || account !== uid))
      )
        return;
      if (rebase) {
        // Only reapply edits whose original rows are intact. Never overwrite
        // a newer edit to the same task, including a running timer.
        const pending = await db.sync_queue.toArray();
        if (!pending.length || !mergeIndependentChanges(snapshot.data, pending)) return;
      } else if (await db.sync_queue.count()) {
        if (!recover) return;
        // The backup and the replacement are committed together or neither is.
        const records: Record<string, unknown> = {};
        for (const table of tables) records[table] = await db[table].toArray();
        records.pending = await db.sync_queue.toArray();
        records.clock = (await db.settings.get(CLOCK_KEY))?.value;
        await db.settings.put({ key: 'home-recovery:' + new Date().toISOString(), value: records });
        await db.sync_queue.clear();
        await db.settings.delete(CLOCK_KEY);
        // Received but uncommitted assignments can be recovered from the parent.
        await db.settings.delete('desk-received:' + uid);
      }
      isPullingCloud = true;
      try {
        for (const name of tables) {
          if (!Array.isArray(snapshot.data[name])) throw Error('数据不完整');
          await db[name].clear();
          await db.table(name).bulkPut(snapshot.data[name]);
        }
        if (!recover) await restoreReturnedClocks();
        await db.settings.put({ key: homeRevision, value: snapshot.revision });
        return true;
      } finally {
        isPullingCloud = false;
      }
    });
    if (changed && typeof window !== 'undefined') window.dispatchEvent(new Event('pace_study_updated'));
    return changed;
  },

  bootstrapSyncHooks() {
    if (installed) return;
    installed = true;
    const tables = [
      'tasks',
      'execution_logs',
      'daily_anchors',
      'habit_templates',
      'goals',
      'goal_comments',
    ] as const;

    tables.forEach((tableName) => {
      db[tableName].hook('creating', function (_, obj, trans) {
        if (isPullingCloud || !account) return;
        this.onsuccess = (key) =>
          queue(trans, { table: tableName, action: 'create', recordId: String(key), payload: obj });
      });
      db[tableName].hook('updating', function (_, key, obj, trans) {
        if (isPullingCloud || !account) return;
        this.onsuccess = (updated) =>
          queue(trans, {
            table: tableName,
            action: 'update',
            ...(home ? { before: obj } : {}),
            recordId: String(key),
            payload: updated ?? obj,
          });
      });
      db[tableName].hook('deleting', function (key, obj, trans) {
        if (isPullingCloud || !account) return;
        queue(trans, {
          table: tableName,
          action: 'delete',
          ...(home ? { before: obj } : {}),
          recordId: String(key),
        });
      });
    });

    // Auto-retry on network reconnect
    if (typeof window !== 'undefined') {
      window.addEventListener('online', SyncService.triggerSync);
    }
  },

  syncTimeout: null as ReturnType<typeof setTimeout> | null,

  triggerSync() {
    if (typeof window === 'undefined') return;

    if (SyncService.syncTimeout) {
      clearTimeout(SyncService.syncTimeout);
    }

    SyncService.syncTimeout = setTimeout(() => void SyncService.flush(), 2000);
  },

  // The child must persist a received assignment before acknowledging it
  // to the parent, including when the child closes the desk immediately.
  async flush() {
    if (flushing) await flushing;
    if (!flushing)
      flushing = SyncService.push().finally(() => {
        flushing = undefined;
      });
    await flushing;
  },

  async push() {
    if (typeof window === 'undefined' || !navigator.onLine || !account) return;

    // 检查当前是否是登录状态 (使用 cookie 获取或请求 API)
    // 出于性能考虑，此处可以直接依靠 cookie 由服务端 401 拦截

    try {
      const owner = account;
      const ops = await db.sync_queue
        .orderBy('id')
        .filter((op) => !op.owner || op.owner === owner)
        .toArray();
      if (account !== owner) return;
      if (ops.length === 0) return;

      const revision = home ? ((await db.settings.get(homeRevision))?.value ?? 0) : undefined;
      const batch = home ? ops[0].operationId + ':' + ops[ops.length - 1].operationId : undefined;
      if (owner !== account) return;
      const res = await fetch('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ops: ops.map((entry) => ({ ...entry, before: undefined })),
          account: owner,
          childId: managedChild,
          revision,
          batch,
        }),
      });

      if (res.ok) {
        // 删除成功同步的操作记录
        const opIds = ops.map((o) => o.id as number);
        await db.transaction('rw', db.sync_queue, db.settings, async () => {
          await db.sync_queue.bulkDelete(opIds);
          if (home && (await db.settings.get(homeRevision))?.value === revision)
            await db.settings.put({ key: homeRevision, value: revision + 1 });
        });
        window.dispatchEvent(new Event('pace_sync_success'));
      } else if (home && res.status === 409) {
        if ((await res.json()).retry && (await SyncService.pullHome(owner, false, true)))
          SyncService.triggerSync();
        else window.dispatchEvent(new Event('pace_sync_conflict'));
      } else if (res.status === 401 || (home && res.status === 403)) {
        // 过期时保留离线改动，重新登录同一账号再提交。
        if (account === owner) account = null;
        window.dispatchEvent(new Event('pace_force_logout'));
      }
    } catch (e) {
      console.warn('Background sync failed, will retry later', e);
    }
  },
};

type Entry = Record<string, unknown>;
function comparable(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(comparable).join(',') + ']';
  if (value && typeof value === 'object')
    return JSON.stringify(
      Object.entries(value)
        .filter(([, v]) => v != null)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, v]) => [key, comparable(v)]),
    );
  return JSON.stringify(value);
}
export function mergeIndependentChanges(snapshot: Record<string, Entry[]>, ops: SyncQueueItem[]) {
  const seen = new Set<string>();
  for (const op of ops) {
    const rows = snapshot[op.table];
    if (!Array.isArray(rows)) return false;
    const key = op.table === 'daily_anchors' ? 'date' : 'id';
    const index = rows.findIndex((row) => String(row[key]) === String(op.recordId));
    const id = op.table + ':' + op.recordId;
    if (!seen.has(id)) {
      if (
        op.action === 'create'
          ? index >= 0
          : !op.before || index < 0 || comparable(op.before) !== comparable(rows[index])
      )
        return false;
      seen.add(id);
    }
    if (index >= 0) rows.splice(index, 1);
    if (op.action !== 'delete') {
      if (!op.payload) return false;
      const numeric = op.table === 'tasks' || op.table === 'execution_logs';
      rows.push({ ...op.payload, [key]: numeric ? Number(op.recordId) : op.recordId });
    }
  }
  return true;
}
