import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../api/client';
import type { AiStatus, AnswerBlock, ChatMessage, Item } from '../types';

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

/* The conversation. Lives outside React so an answer keeps arriving while you look around the app. */

export interface Turn {
  id: number;
  question: string;
  blocks: AnswerBlock[];
  state: 'answering' | 'done' | 'failed';
  error?: string;
}

const STORAGE_KEY = 'lifelog:conversation';
const restore = (): Turn[] => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]') as Turn[];
    return saved.map((turn) => (turn.state === 'answering' ? { ...turn, state: 'failed', error: 'This answer was cut short.' } : turn));
  } catch {
    return [];
  }
};

let turns = restore();
let running: AbortController | null = null;
const turnListeners = new Set<() => void>();
const setTurns = (next: Turn[]) => {
  turns = next;
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(turns));
  turnListeners.forEach((listener) => listener());
};
const patchTurn = (id: number, patch: (turn: Turn) => Partial<Turn>) =>
  setTurns(turns.map((turn) => (turn.id === id ? { ...turn, ...patch(turn) } : turn)));

export const useConversation = () =>
  useSyncExternalStore((listener) => {
    turnListeners.add(listener);
    return () => void turnListeners.delete(listener);
  }, () => turns);

/** What was said, in words, so a follow-up question makes sense. */
function describe(blocks: AnswerBlock[], items: Map<string, Item>): string {
  const names = (ids: string[]) => ids.map((id) => items.get(id)?.title ?? 'an item').join(', ');
  return blocks
    .map((b) => {
      if (b.type === 'text') return b.text;
      if (b.type === 'items') return `${b.title}: ${names(b.items)}`;
      if (b.type === 'outfit') return `Suggested ${b.kind} "${b.name}": ${names(b.items)}. ${b.why}`;
      if (b.type === 'gap') return `Suggested getting (${b.priority}): ${b.name}. ${b.why}`;
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

export async function ask(question: string, items: Map<string, Item>) {
  running?.abort();
  const controller = (running = new AbortController());
  const messages: ChatMessage[] = turns
    .filter((turn) => turn.blocks.length)
    .slice(-6)
    .flatMap((turn) => [
      { role: 'user', text: turn.question },
      { role: 'assistant', text: describe(turn.blocks, items) || '(no answer)' },
    ]);
  const id = Date.now();
  setTurns([...turns, { id, question, blocks: [], state: 'answering' }]);
  try {
    await api.ai.ask(
      [...messages, { role: 'user', text: question }],
      (block) => patchTurn(id, (turn) => ({ blocks: [...turn.blocks, block] })),
      controller.signal,
    );
    patchTurn(id, (turn) => (turn.blocks.length ? { state: 'done' } : { state: 'failed', error: 'No answer came back. Try again.' }));
  } catch (err) {
    patchTurn(id, (turn) =>
      controller.signal.aborted
        ? { state: turn.blocks.length ? 'done' : 'failed', error: 'Stopped.' }
        : { state: 'failed', error: err instanceof Error ? err.message : 'Something went wrong. Try again.' },
    );
  }
}

export const stopAnswer = () => running?.abort();

export function startOver() {
  running?.abort();
  setTurns([]);
}

/** Asks a failed question again in its place. */
export function retryTurn(turn: Turn, items: Map<string, Item>) {
  setTurns(turns.filter((t) => t.id !== turn.id));
  void ask(turn.question, items);
}
