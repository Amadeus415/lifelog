/**
 * Runs edits to the same thing one after another, so fast taps can't land out of order.
 * `latest` is false when a newer edit is already queued; its response will supersede this one.
 */
const pending = new Map<string, Promise<unknown>>();

export async function enqueue<T>(key: string, task: () => Promise<T>): Promise<{ value: T; latest: boolean }> {
  const previous = pending.get(key);
  const run = (async () => {
    await previous?.catch(() => {});
    return task();
  })();
  pending.set(key, run);
  try {
    const value = await run;
    return { value, latest: pending.get(key) === run };
  } finally {
    if (pending.get(key) === run) pending.delete(key);
  }
}

export const hasPendingEdits = () => pending.size > 0;
