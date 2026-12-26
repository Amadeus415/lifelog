import { ChevronRight, PersonStanding, Plus, UserRound } from 'lucide-react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { fitPath } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import type { Fit } from '../../types';
import { formatDay } from '../../utils/format';
import { follow } from '../layout/Rail';
import { TopBar } from '../layout/TopBar';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/Controls';
import { Photo } from '../ui/Photo';

/** Photos of you in your clothes, newest first. */
export function FitsView() {
  const { fits, status } = useCatalogue();
  const { openDialog } = useUI();
  const add = () => openDialog({ type: 'add-fit' });

  return (
    <>
      <TopBar />
      <main className="px-4 pb-32 lg:px-10 lg:pb-20">
        <div className="flex items-end justify-between gap-4 pt-6 pb-5 lg:pt-9 lg:pb-7">
          <div>
            <h1 className="title text-[2rem] lg:text-[2.75rem]">Fits</h1>
            <p className="mt-1.5 text-ink-3">What you wore, and how it sat on you.</p>
          </div>
          <Button icon={Plus} className="lg:hidden" onClick={add}>
            Add
          </Button>
        </div>

        {status === 'ready' && <AboutYou />}

        {status === 'loading' ? (
          <div className={grid}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="skeleton aspect-[3/4] rounded-2xl" />
            ))}
          </div>
        ) : fits.length ? (
          <div className={grid}>
            {fits.map((fit) => (
              <FitCard key={fit.id} fit={fit} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={PersonStanding}
            title="Log what you wear"
            action={
              <Button variant="primary" icon={Plus} onClick={add}>
                Add a fit
              </Button>
            }
          >
            Take a mirror photo. When you want a second opinion, ask how it fits and what would make it better.
          </EmptyState>
        )}
      </main>
    </>
  );
}

const grid = 'grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] lg:gap-x-6 lg:gap-y-9';

function AboutYou() {
  const { about } = useCatalogue();
  const { openDialog } = useUI();
  return (
    <button
      type="button"
      onClick={() => openDialog({ type: 'about' })}
      className="group mb-7 flex w-full max-w-3xl items-center gap-4 rounded-2xl border bg-card px-4 py-3.5 text-left transition hover:border-accent/50 hover:shadow-lift lg:mb-9"
    >
      <UserRound className="size-5 shrink-0 text-accent" strokeWidth={1.6} />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">About you</span>
        <span className="line-clamp-2 text-[0.8125rem] text-pretty text-ink-3">
          {about || 'Add your height, sizes and how you like clothes to sit, so advice suits you.'}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-ink-3 transition group-hover:translate-x-0.5 group-hover:text-ink" />
    </button>
  );
}

function FitCard({ fit }: { fit: Fit }) {
  const line = fit.feedbackState === 'working' ? 'Looking at the fit' : (fit.feedback?.summary ?? fit.note);
  return (
    <a href={fitPath(fit.id)} onClick={follow(fitPath(fit.id))} className="group/fit block min-w-0 rounded-2xl">
      <span className="block aspect-[3/4] overflow-hidden rounded-2xl bg-stage">
        <Photo src={fit.photo.thumbUrl} className="object-top ease-out mouse:group-hover/fit:brightness-[0.97]" />
      </span>
      <span className="mt-2.5 block px-0.5 font-medium">{formatDay(fit.wornOn)}</span>
      {line && <span className="mt-0.5 line-clamp-2 px-0.5 text-[0.8125rem] text-pretty text-ink-3">{line}</span>}
    </a>
  );
}
