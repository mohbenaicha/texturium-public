import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectStore } from '../projects/ProjectStore';
import { isStorageLow, type StorageEstimate } from '../projects/storage/storageHealth';

export interface StorageWarning {
  estimate: StorageEstimate | null;
  full: boolean; // a save failed for lack of space
  warn: boolean; // space is low or a save failed
  check(): Promise<void>; // reads the estimate again
  reportFull(): void;
}

/** Reads the storage estimate when the view opens and on `check`; the warning is on while space is low or a save has reported the browser full. */
export function useStorageWarning(store: Pick<ProjectStore, 'estimateStorage'>): StorageWarning {
  const [estimate, setEstimate] = useState<StorageEstimate | null>(null);
  const [full, setFull] = useState(false);
  const mounted = useRef(true);
  const asked = useRef(0); // counts estimate requests so an older answer cannot replace a newer one

  const check = useCallback(async (): Promise<void> => {
    asked.current += 1;
    const mine = asked.current;
    const read = await store.estimateStorage();
    if (!mounted.current || mine !== asked.current) return; // gone, or a newer estimate was asked for
    setEstimate(read);
    if (read !== null && !isStorageLow(read)) setFull(false); // room again, e.g. after a delete
  }, [store]);

  useEffect(() => {
    mounted.current = true;
    void check();
    return () => {
      mounted.current = false;
    };
  }, [check]);

  const reportFull = useCallback(() => setFull(true), []);
  return { estimate, full, warn: full || isStorageLow(estimate), check, reportFull };
}
