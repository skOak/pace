import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { db } from '@/lib/db';
import { type StudyPreferences, PREF_KEY, CLOCK_KEY } from '@/lib/study-clock';
import { readClock } from '@/services/study-service';

export function DeskOptions({ prefs, close }: { prefs: StudyPreferences; close: () => void }) {
  const [draft, update] = useState(prefs);
  const [error, setError] = useState('');
  const save = async () => {
    try {
      await db.transaction('rw', db.settings, async () => {
        await db.settings.put({ key: PREF_KEY, value: draft });
        const clock = await readClock();
        if (
          clock &&
          clock.mode === 'pomodoro' &&
          !clock.logStart &&
          clock.phase === 'work' &&
          clock.duration === clock.left
        ) {
          await db.settings.put({
            key: CLOCK_KEY,
            value: {
              ...clock,
              focus: draft.focus,
              rest: draft.rest,
              duration: draft.focus * 60000,
              left: draft.focus * 60000,
            },
          });
        }
      });
      close();
    } catch {
      setError('无法保存，请检查设备存储空间');
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-auto">
        <DialogHeader>
          <DialogTitle>书桌设置</DialogTitle>
          <DialogDescription>已开始的一轮会沿用原来的时间。</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <label>
              专注（分钟）
              <Input
                className="mt-2 h-12 text-base"
                type="number"
                min={1}
                max={90}
                required
                value={draft.focus || ''}
                onChange={(e) => update({ ...draft, focus: Number(e.target.value) })}
              />
            </label>
            <label>
              休息（分钟）
              <Input
                className="mt-2 h-12 text-base"
                type="number"
                min={1}
                max={30}
                required
                value={draft.rest || ''}
                onChange={(e) => update({ ...draft, rest: Number(e.target.value) })}
              />
            </label>
          </div>
          <label>
            约定收尾时间
            <Input
              className="mt-2 h-12 text-base"
              type="time"
              required
              value={draft.finish}
              onChange={(e) => update({ ...draft, finish: e.target.value })}
            />
          </label>
          <label className="flex min-h-11 items-center gap-3">
            <input
              className="size-5 accent-primary"
              type="checkbox"
              checked={draft.sound}
              onChange={(e) => update({ ...draft, sound: e.target.checked })}
            />
            专注和休息结束时播放提示音
          </label>
          <label className="flex min-h-11 items-center gap-3">
            <input
              className="size-5 accent-primary"
              type="checkbox"
              checked={draft.awake}
              onChange={(e) => update({ ...draft, awake: e.target.checked })}
            />
            计时中保持屏幕常亮（需设备支持）
          </label>
          {error && <p role="alert">{error}</p>}
          <Button type="submit" size="lg">
            保存设置
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
