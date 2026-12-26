import { ArrowUp, Lightbulb, Plus, RotateCw, Square, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ask, retryTurn, startOver, stopAnswer, useAiStatus, useConversation, type Turn } from '../../hooks/useAi';
import { useCatalogue } from '../../hooks/useCatalogue';
import { usePreferences } from '../../hooks/usePreferences';
import { useUI } from '../../hooks/useUI';
import type { Section, Want } from '../../types';
import { cx, plural } from '../../utils/format';
import { TopBar } from '../layout/TopBar';
import { Button, IconButton } from '../ui/Button';
import { Answer } from './Answer';

/** Reason about what you own: what's missing, what goes together, what you have twice. */
export function AskView() {
  const { items, itemsById, sections, wants, fits, status } = useCatalogue();
  const turns = useConversation();
  const ai = useAiStatus();
  const end = useRef<HTMLDivElement>(null);
  const answering = turns.at(-1)?.state === 'answering';
  const owned = items.filter((i) => i.status !== 'archived').length;
  const suggestions = useMemo(() => suggest(sections, fits.length > 0), [sections, fits.length]);
  const off = ai !== null && !ai.ready;

  const send = (question: string) => void ask(question, itemsById);

  // Bring a new question into view; after that, let people read at their own pace.
  const asked = turns.length;
  const seen = useRef(asked);
  useEffect(() => {
    if (asked > seen.current) end.current?.previousElementSibling?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    seen.current = asked;
  }, [asked]);

  return (
    <>
      <TopBar
        actions={
          turns.length > 0 && (
            <Button icon={Plus} onClick={startOver}>
              New question
            </Button>
          )
        }
      />
      <main className="mx-auto grid max-w-[1180px] grid-cols-1 gap-x-14 px-4 pb-52 lg:grid-cols-[minmax(0,1fr)_320px] lg:px-10 lg:pb-36">
        <div className="min-w-0">
          {turns.length === 0 ? (
            <>
              <h1 className="title pt-6 text-[2rem] lg:pt-9 lg:text-[2.75rem]">What do you need?</h1>
              <p className="mt-1.5 text-ink-3">
                {status === 'ready' && (owned ? `Answers come from the ${plural(owned, 'item')} in your catalogue.` : 'Add a few items first, so there’s something to go on.')}
              </p>
              {off && <p className="mt-6 max-w-xl rounded-xl bg-rail px-4 py-3 text-pretty text-ink-2">{ai.reason}</p>}
              {owned > 0 && !off && (
                <ul className="mt-7 grid gap-2.5 sm:grid-cols-2">
                  {suggestions.map((question) => (
                    <li key={question}>
                      <button
                        type="button"
                        onClick={() => send(question)}
                        className="h-full w-full rounded-2xl border bg-card px-4 py-3.5 text-left font-medium text-pretty transition duration-150 hover:border-accent/50 hover:shadow-lift active:scale-[0.99]"
                      >
                        {question}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <div className="space-y-12 pt-3 lg:pt-9">
              <Button variant="ghost" icon={Plus} onClick={startOver} className="mb-1 -ml-2 !px-3 lg:hidden">
                New question
              </Button>
              {turns.map((turn, i) => (
                <TurnView key={turn.id} turn={turn} last={i === turns.length - 1} count={owned} onAsk={send} onRetry={() => retryTurn(turn, itemsById)} />
              ))}
              <div ref={end} />
            </div>
          )}
        </div>
        <ToGet wants={wants} />
      </main>
      <Composer disabled={off || !owned} answering={answering} followUp={turns.length > 0} onSend={send} />
    </>
  );
}

/** Starting points that suit the sections in use. */
function suggest(sections: Section[], hasFits: boolean): string[] {
  const has = (slug: string) => sections.some((s) => s.slug === slug && s.itemCount > 0);
  const busiest = [...sections]
    .filter((s) => s.itemCount > 0 && !['clothes', 'work', 'going-out'].includes(s.slug))
    .sort((a, b) => b.itemCount - a.itemCount)[0];
  return [
    'What should I get next, and why?',
    ...(busiest ? [`What am I missing for ${busiest.name}?`] : []),
    has('work') ? 'Put together three work outfits from what I own' : 'Put together three outfits from what I own',
    has('backpacking') || has('camping') ? 'Am I ready for a cold, wet weekend outdoors?' : 'Am I ready for winter?',
    hasFits ? 'Going by my fits, which cuts and sizes suit me?' : 'Do I own things that do the same job?',
    'What could I let go of?',
  ];
}

function TurnView({ turn, last, count, onAsk, onRetry }: { turn: Turn; last: boolean; count: number; onAsk: (q: string) => void; onRetry: () => void }) {
  return (
    <section className="scroll-mt-24">
      <h2 className="title mb-5 text-[1.75rem] text-pretty lg:text-[2rem]">{turn.question}</h2>
      <Answer blocks={turn.blocks} onAsk={last && turn.state !== 'answering' ? onAsk : undefined} />
      {turn.state === 'answering' && (
        <p role="status" className={cx('flex items-center gap-2.5 text-ink-3', turn.blocks.length > 0 && 'mt-5')}>
          <Lightbulb className="size-4 animate-pulse text-accent" />
          {turn.blocks.length ? 'Still thinking' : `Looking through your ${plural(count, 'item')}`}
        </p>
      )}
      {turn.state === 'failed' && (
        <div className="mt-5 flex flex-wrap items-center gap-3 text-ink-2">
          <span>{turn.error}</span>
          <Button icon={RotateCw} onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
    </section>
  );
}

function Composer({ disabled, answering, followUp, onSend }: { disabled: boolean; answering: boolean; followUp: boolean; onSend: (question: string) => void }) {
  const { railCollapsed } = usePreferences();
  const [text, setText] = useState('');
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!text.trim() || disabled || answering) return;
    onSend(text.trim());
    setText('');
  };
  return (
    <div
      className={cx(
        'pointer-events-none fixed inset-x-0 bottom-[calc(3.75rem+max(0.25rem,env(safe-area-inset-bottom)))] z-20 bg-gradient-to-t from-canvas typing:bottom-(--keyboard) from-60% to-transparent px-4 pt-8 pb-3 lg:bottom-0 lg:px-10 lg:pb-6',
        railCollapsed ? 'lg:left-[68px]' : 'lg:left-[248px]',
      )}
    >
      <div className="mx-auto grid max-w-[1100px] lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-14">
        <form
          onSubmit={submit}
          className="pointer-events-auto flex items-end gap-2 rounded-3xl border bg-card py-1.5 pr-1.5 pl-5 shadow-lift transition focus-within:border-accent/60 focus-within:ring-4 focus-within:ring-accent/10"
        >
          <textarea
            rows={1}
            value={text}
            disabled={disabled}
            maxLength={2000}
            aria-label="Ask about your things"
            placeholder={followUp ? 'Ask a follow-up' : 'What should I pack for Patagonia?'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              submit();
            }}
            className="[field-sizing:content] max-h-40 min-w-0 flex-1 resize-none self-center bg-transparent py-1.5 text-[0.9375rem]"
          />
          {answering ? (
            <button type="button" aria-label="Stop" title="Stop" onClick={stopAnswer} className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-canvas">
              <Square className="size-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Ask"
              title="Ask"
              disabled={disabled || !text.trim()}
              className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-on-accent transition active:scale-90 disabled:opacity-35"
            >
              <ArrowUp className="size-5" strokeWidth={2.2} />
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

/** The short list of things to get. Getting one leads straight to photographing it. */
function ToGet({ wants }: { wants: Want[] }) {
  const { addWant, removeWant } = useCatalogue();
  const { openDialog, toast } = useUI();
  const [name, setName] = useState('');

  const remove = (want: Want, message = `Removed ${want.name}`) => {
    void removeWant(want.id);
    toast(message, { action: { label: 'Undo', onClick: () => void addWant(want) } });
  };

  return (
    <aside aria-label="To get" className="pt-12 lg:pt-10">
      <div className="lg:sticky lg:top-24">
        <h2 className="flex items-baseline gap-2 font-medium">
          To get {wants.length > 0 && <span className="text-xs font-normal text-ink-3 tabular-nums">{wants.length}</span>}
        </h2>
        <ul className="mt-2 divide-y border-y empty:hidden">
          {wants.map((want) => (
            <li key={want.id} className="group flex gap-2 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-pretty">{want.name}</p>
                {want.why && <p className="mt-0.5 line-clamp-3 text-[0.8125rem] text-pretty text-ink-3">{want.why}</p>}
                <button
                  type="button"
                  onClick={() => {
                    remove(want, `Took ${want.name} off your list`);
                    openDialog({ type: 'add' });
                  }}
                  className="mt-1.5 text-[0.8125rem] font-medium text-accent hover:underline"
                >
                  Got it, add a photo
                </button>
              </div>
              <IconButton icon={X} label={`Remove ${want.name}`} className="-mt-1.5 -mr-1.5" onClick={() => remove(want)} />
            </li>
          ))}
        </ul>
        <form
          className="mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            void addWant({ name: name.trim() });
            setName('');
          }}
        >
          <input className="field" aria-label="Add something to get" placeholder="Add something to get" maxLength={140} value={name} onChange={(e) => setName(e.target.value)} />
        </form>
      </div>
    </aside>
  );
}
