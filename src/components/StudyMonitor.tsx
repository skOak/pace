'use client';

import { useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { preferences, readClock, reconcileClock } from '@/services/study-service';
import { db } from '@/lib/db';

let audio: AudioContext | undefined;

export function enableChime() {
  try {
    if (!window.AudioContext) return;
    audio ??= new AudioContext();
    void audio.resume().catch(() => {});
  } catch {
    /* Audio is optional on iPad. */
  }
}

function chime() {
  if (!audio || audio.state !== 'running') return;
  const tone = audio.createOscillator(),
    gain = audio.createGain(),
    t = audio.currentTime;
  tone.frequency.value = 660;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.08, t + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
  tone.connect(gain).connect(audio.destination);
  tone.start(t);
  tone.stop(t + 0.7);
}

// Lives above the routes so switching to notes, Today or Family won't lose the boundary.
export function StudyMonitor() {
  const observed = useLiveQuery(async () => {
    const clock = await readClock();
    if (!clock) return;
    const task = await db.tasks.get(clock.taskId);
    return { clock, status: task?.status };
  });
  useEffect(() => {
    if (!observed) return;
    const { clock } = observed;
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function check() {
      clearTimeout(timer);
      try {
        if (await reconcileClock()) {
          window.dispatchEvent(new Event('pace_clock_boundary'));
          if ((await preferences()).sound) chime();
          return;
        }
        if (active && clock.deadline && clock.deadline > Date.now())
          timer = setTimeout(check, clock.deadline - Date.now() + 20);
      } catch (error) {
        console.error('书桌计时校准失败', error);
        if (active) timer = setTimeout(check, 5000);
      }
    }
    void check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
    };
  }, [observed]);
  return null;
}

export function useAwake(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | undefined,
      active = true;
    async function request() {
      if (document.visibilityState !== 'visible') return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (!active) await next.release();
        else lock = next;
      } catch {
        /* Low Power Mode can deny the request. */
      }
    }
    void request();
    document.addEventListener('visibilitychange', request);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', request);
      void lock?.release();
    };
  }, [enabled]);
}
