'use client';
import { useEffect } from 'react';

// Live Dexie views already refresh themselves. These reports use computed snapshots.
export function useStudyUpdates(load: () => unknown) {
  useEffect(() => {
    const refresh = () => {
      void load();
    };
    window.addEventListener('pace_study_updated', refresh);
    return () => window.removeEventListener('pace_study_updated', refresh);
  }, [load]);
}
