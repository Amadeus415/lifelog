import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../api/client';
import type { AiStatus } from '../types';

/* Whether Claude is ready to help. */

let status: AiStatus | null = null;
const statusListeners = new Set<() => void>();
const setStatus = (next: AiStatus) => {
  status = next;
  statusListeners.forEach((listener) => listener());
};

/** null until known. */
export function useAiStatus() {
  const value = useSyncExternalStore((listener) => {
    statusListeners.add(listener);
    return () => void statusListeners.delete(listener);
  }, () => status);
  useEffect(() => {
    void api.ai.status().then(setStatus, () => {});
  }, []);
  return value;
}

export const setAiEnabled = (enabled: boolean) => api.ai.setEnabled(enabled).then(setStatus);
