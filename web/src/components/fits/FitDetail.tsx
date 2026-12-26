import { ArrowLeft, Lightbulb, LoaderCircle, Pencil, Plus, RotateCw, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { useAiStatus } from '../../hooks/useAi';
import { useCatalogue } from '../../hooks/useCatalogue';
import { goBack, navigate } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import type { Fit, FitFeedback, FitVerdict } from '../../types';
import { cx, formatDay } from '../../utils/format';
import { Answer, ItemStrip } from '../ask/Answer';
import { OfflineNote } from '../layout/OfflineNote';
import { Button, IconButton } from '../ui/Button';
import { EmptyState, Field, FieldGroup } from '../ui/Controls';
import { ItemThumb, Photo } from '../ui/Photo';

export function FitDetail({ id }: { id: string }) {
  const { fits, status, removeFit } = useCatalogue();
  const { confirm, toast } = useUI();
  const fit = fits.find((f) => f.id === id);

  if (!fit) {
    return status === 'ready' ? (
      <EmptyState icon={X} title="This fit is gone" action={<Button onClick={() => navigate('/fits', { replace: true })}>See all fits</Button>} />
    ) : (
      <div className="p-10">
        <div className="skeleton h-10 w-72 rounded-lg" />
      </div>
    );
  }

  const remove = async () => {
    const ok = await confirm({ title: 'Delete this fit?', body: 'The photo and its feedback go too. Your clothes stay in the catalogue.', confirmLabel: 'Delete fit' });
    if (!ok || !(await removeFit(id))) return;
    navigate('/fits', { replace: true });
    toast('Deleted the fit');
  };

  return (
    <>
      <div className="pt-safe sticky top-0 z-20 border-b bg-canvas/85 backdrop-blur-xl">
        <OfflineNote />
        <div className="flex h-14 items-center gap-1 px-2 lg:h-16 lg:px-8">
          <button type="button" onClick={() => goBack('/fits')} className="flex h-10 items-center gap-2 rounded-full pr-4 pl-3 font-medium text-ink-2 hover:bg-hover hover:text-ink">
            <ArrowLeft className="size-[1.1rem]" strokeWidth={1.9} /> Fits
          </button>
          <IconButton icon={Trash2} label="Delete fit" className="ml-auto" onClick={() => void remove()} />
        </div>
      </div>

      <main className="grid max-w-[1180px] grid-cols-[minmax(0,1fr)] items-start gap-8 px-4 pt-4 pb-32 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-14 lg:px-10 lg:pt-9 lg:pb-20">
        <div className="overflow-hidden rounded-2xl bg-stage max-lg:max-h-[56dvh] lg:sticky lg:top-24" style={{ aspectRatio: `${fit.photo.width} / ${fit.photo.height}` }}>
          <Photo eager className="object-contain" src={fit.photo.url} alt={`What you wore on ${formatDay(fit.wornOn)}`} />
        </div>
        <Details fit={fit} />
      </main>
    </>
  );
}

function Details({ fit }: { fit: Fit }) {
  const { updateFit, getFeedback } = useCatalogue();
  const { openDialog } = useUI();
  // What's being typed, or null when it matches what's saved.
  const [note, setNote] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);

  const saveNote = () => {
    if (note !== null && note.trim() !== fit.note) void updateFit(fit.id, { note: note.trim() });
    setNote(null);
  };
  const saveDay = () => {
    if (day && day !== fit.wornOn) void updateFit(fit.id, { wornOn: day });
    setDay(null);
  };
  const pickItems = () => openDialog({ type: 'pick-worn', fitId: fit.id });

  return (
    <div className="min-w-0 space-y-8">
      <h1 className="title text-[2rem] lg:text-[2.5rem]">{formatDay(fit.wornOn)}</h1>

      <div className="space-y-5">
        <Field label="Note">
          <textarea
            className="field [field-sizing:content] min-h-20 resize-none"
            maxLength={2000}
            placeholder="How did it feel? Anything you’re unsure about?"
            value={note ?? fit.note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={saveNote}
          />
        </Field>
        <Field label="Worn on">
          <input type="date" className="field !w-auto" value={day ?? fit.wornOn} onChange={(e) => setDay(e.target.value)} onBlur={saveDay} />
        </Field>
      </div>

      <FieldGroup
        label="What you’re wearing"
        action={
          fit.itemIds.length > 0 && (
            <button type="button" onClick={pickItems} className="tap inline-flex items-center gap-1.5 text-accent hover:underline">
              <Pencil className="size-3.5" /> Change
            </button>
          )
        }
      >
        {fit.itemIds.length ? (
          <ItemStrip ids={fit.itemIds} />
        ) : (
          <Button icon={Plus} onClick={pickItems}>
            Pick from your catalogue
          </Button>
        )}
      </FieldGroup>

      <Feedback
        fit={fit}
        onAsk={() => {
          saveNote(); // On a phone, tapping a button can leave the note focused.
          void getFeedback(fit.id);
        }}
      />
    </div>
  );
}

function Feedback({ fit, onAsk }: { fit: Fit; onAsk: () => void }) {
  const ai = useAiStatus();
  const { feedback, feedbackState } = fit;
  const working = feedbackState === 'working';
  const off = ai !== null && !ai.ready;

  return (
    <section aria-label="Feedback" className="border-t pt-7">
      <div className="flex min-h-10 items-center justify-between gap-4">
        <h2 className="title text-2xl">How it fits</h2>
        {feedback && !working && (
          <Button icon={RotateCw} disabled={off} onClick={onAsk}>
            Look again
          </Button>
        )}
      </div>

      {working && (
        <p role="status" className="mt-4 flex items-center gap-2.5 text-ink-2">
          <LoaderCircle className="size-4 animate-spin text-accent" /> Looking at how it sits. You can leave this page.
        </p>
      )}
      {feedbackState === 'failed' && <p className="mt-4 rounded-xl bg-danger-wash px-4 py-3 text-pretty text-danger">{fit.feedbackError}</p>}
      {off && <p className="mt-4 rounded-xl bg-rail px-4 py-3 text-pretty text-ink-2">{ai.reason}</p>}

      {!feedback && !working && (
        <div className="mt-3">
          <p className="max-w-[60ch] text-pretty text-ink-2">
            Claude looks at this photo along with your note, your catalogue and what you’ve said about yourself. The photo isn’t sent until you ask.
          </p>
          <Button variant="primary" icon={Lightbulb} disabled={off} onClick={onAsk} className="mt-4">
            Get feedback
          </Button>
        </div>
      )}
      {feedback && <Opinion feedback={feedback} faded={working} />}
    </section>
  );
}

const VERDICTS: Record<FitVerdict, { label: string; tone: string }> = {
  'too-tight': { label: 'Too tight', tone: 'bg-danger-wash text-danger' },
  close: { label: 'Close', tone: 'bg-rail text-ink-2' },
  right: { label: 'Fits well', tone: 'bg-wash text-accent-strong' },
  relaxed: { label: 'Relaxed', tone: 'bg-rail text-ink-2' },
  'too-loose': { label: 'Too loose', tone: 'bg-danger-wash text-danger' },
  unclear: { label: 'Hard to tell', tone: 'bg-rail text-ink-3' },
};

function Opinion({ feedback, faded }: { feedback: FitFeedback; faded: boolean }) {
  const { itemsById } = useCatalogue();
  const { openItem } = useUI();
  return (
    <div className={cx('mt-4 space-y-7 transition-opacity', faded && 'opacity-45')}>
      <p className="max-w-[68ch] text-[0.9375rem] leading-relaxed text-pretty lg:text-base lg:leading-relaxed">{feedback.summary}</p>

      {feedback.pieces.length > 0 && (
        <ul className="divide-y border-y">
          {feedback.pieces.map((piece, i) => {
            const item = piece.itemId ? itemsById.get(piece.itemId) : undefined;
            return (
              <li key={i} className="flex gap-3.5 py-3.5">
                {item && (
                  <button type="button" aria-label={`Open ${item.title}`} onClick={() => openItem(item.id)} className="shrink-0 self-start rounded-md">
                    <ItemThumb item={item} className="h-15 w-11.5 rounded-md" />
                  </button>
                )}
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-medium">
                    {piece.name}
                    <span className={cx('rounded-full px-2 py-0.5 text-xs', VERDICTS[piece.fit].tone)}>{VERDICTS[piece.fit].label}</span>
                  </p>
                  <p className="mt-1 text-pretty text-ink-2">{piece.note}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {feedback.tips.length > 0 && (
        <div>
          <h3 className="mb-2 font-medium">Try this</h3>
          <ul className="max-w-[68ch] list-disc space-y-1.5 pl-5 text-ink-2 marker:text-accent">
            {feedback.tips.map((tip) => (
              <li key={tip} className="text-pretty">
                {tip}
              </li>
            ))}
          </ul>
        </div>
      )}

      {feedback.gaps.length > 0 && (
        <div>
          <h3 className="mb-3 font-medium">Worth getting</h3>
          <Answer blocks={feedback.gaps.map((gap) => ({ type: 'gap', priority: 'useful', ...gap }))} />
        </div>
      )}
    </div>
  );
}
