import { Heart, Layers, Plus, SearchX } from 'lucide-react';
import { useState } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { usePreferences } from '../../hooks/usePreferences';
import { kitPath } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import type { Kit, KitType } from '../../types';
import { haptic } from '../../utils/device';
import { cx, plural, SEASON_LABELS } from '../../utils/format';
import { follow } from '../layout/Rail';
import { TopBar } from '../layout/TopBar';
import { SectionIcon } from '../sections/SectionPills';
import { Button } from '../ui/Button';
import { EmptyState, pillClass, Segmented } from '../ui/Controls';
import { KitMosaic } from './KitMosaic';

export function KitsView() {
  const { kits, sections, status } = useCatalogue();
  const { openDialog, query, setQuery } = useUI();
  const [type, setType] = useState<KitType | 'all'>('all');
  const [sectionId, setSectionId] = useState<string | null>(null);

  const ofType = kits.filter((kit) => type === 'all' || kit.type === type);
  const used = sections.filter((s) => ofType.some((kit) => kit.sectionId === s.id));
  // A section that no longer applies after switching type shouldn't hide everything.
  const section = used.find((s) => s.id === sectionId);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const visible = ofType.filter((kit) => {
    const text = `${kit.name} ${kit.occasion} ${kit.description} ${kit.section?.name ?? ''}`.toLowerCase();
    return (!section || kit.sectionId === section.id) && words.every((w) => text.includes(w));
  });

  const create = () => openDialog({ type: 'kit-form', defaultType: type === 'all' ? undefined : type });

  return (
    <>
      <TopBar
        searchPlaceholder="Search outfits and kits"
        actions={
          <Button icon={Plus} onClick={create}>
            New outfit or kit
          </Button>
        }
      >
        <div className="no-scrollbar flex items-center gap-3 overflow-x-auto px-4 pb-2.5 lg:px-10 lg:pb-3">
          <Segmented
            label="Show"
            value={type}
            onChange={setType}
            options={[
              { value: 'all', label: 'All' },
              { value: 'outfit', label: 'Outfits' },
              { value: 'kit', label: 'Gear kits' },
            ]}
          />
          <div className="flex gap-1.5">
            {used.map((s) => (
              <button key={s.id} type="button" aria-pressed={s === section} onClick={() => setSectionId(s === section ? null : s.id)} className={pillClass(s === section)}>
                <SectionIcon section={s} /> {s.name}
              </button>
            ))}
          </div>
        </div>
      </TopBar>

      <main className="px-4 pb-32 lg:px-10 lg:pb-20">
        <div className="flex items-end justify-between pt-6 pb-5 lg:pt-9 lg:pb-7">
          <div>
            <h1 className="title text-[2rem] lg:text-[2.75rem]">{type === 'outfit' ? 'Outfits' : type === 'kit' ? 'Gear kits' : 'Outfits & kits'}</h1>
            <p className="mt-1.5 min-h-5 text-ink-3">{status === 'ready' && 'What goes together, ready to wear or pack.'}</p>
          </div>
          <Button icon={Plus} className="lg:hidden" onClick={create}>
            New
          </Button>
        </div>

        {status === 'loading' ? (
          <div className={grid}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="skeleton aspect-[4/5] rounded-2xl" />
            ))}
          </div>
        ) : visible.length ? (
          <div className={grid}>
            {visible.map((kit) => (
              <KitCard key={kit.id} kit={kit} />
            ))}
          </div>
        ) : kits.length ? (
          <EmptyState
            icon={SearchX}
            title="Nothing matches"
            action={
              <Button
                onClick={() => {
                  setQuery('');
                  setType('all');
                  setSectionId(null);
                }}
              >
                Show all
              </Button>
            }
          >
            No outfit or kit fits these filters.
          </EmptyState>
        ) : (
          <EmptyState
            icon={Layers}
            title="Put things together"
            action={
              <Button variant="primary" icon={Plus} onClick={create}>
                New outfit or kit
              </Button>
            }
          >
            Lay out an outfit for work or a party, or build a packing list with weights for your next trip.
          </EmptyState>
        )}
      </main>
    </>
  );
}

const grid = 'grid gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fill,minmax(290px,1fr))]';

function KitCard({ kit }: { kit: Kit }) {
  const { updateKit } = useCatalogue();
  const { weight } = usePreferences();
  const { totalGrams, basePackGrams, packedCount, totalItemCount } = kit.weight;
  const done = totalItemCount > 0 && packedCount === totalItemCount;
  return (
    <article className="group/kit relative">
      <a href={kitPath(kit.id)} onClick={follow(kitPath(kit.id))} className="block rounded-2xl">
        <div className="relative overflow-hidden rounded-2xl">
          <KitMosaic photos={kit.previewPhotos} className="aspect-[4/5] transition-transform duration-500 ease-out mouse:group-hover/kit:scale-[1.015]" />
          {kit.occasion && (
            <span className="absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] truncate rounded-full bg-white/85 px-3 py-1 text-xs font-medium text-[#13343b] shadow-sm backdrop-blur-md dark:bg-black/60 dark:text-white">
              {kit.occasion}
            </span>
          )}
        </div>
        <div className="px-0.5 pt-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="truncate text-base font-medium">{kit.name}</h2>
            <span className="shrink-0 text-[0.8125rem] text-ink-3 tabular-nums">{plural(kit.itemCount, 'item')}</span>
          </div>
          {kit.type === 'kit' ? (
            totalGrams > 0 && (
              <p className="mt-0.5 text-[0.8125rem] text-ink-3 tabular-nums">
                Base: {weight(basePackGrams)} · Total: {weight(totalGrams)}
              </p>
            )
          ) : (
            <p className="mt-0.5 truncate text-[0.8125rem] text-ink-3">
              {[kit.section?.name, kit.season !== 'all-season' && SEASON_LABELS[kit.season]].filter(Boolean).join(' · ') || 'Outfit'}
            </p>
          )}
          {totalItemCount > 0 && (
            <div className="mt-2.5 flex items-center gap-3 text-xs text-ink-3 tabular-nums">
              <Progress value={packedCount} of={totalItemCount} />
              <span className={cx('shrink-0', done && 'font-medium text-accent')}>
                {done ? (kit.type === 'kit' ? 'All packed' : 'Ready') : `${packedCount} of ${totalItemCount} ${kit.type === 'kit' ? 'packed' : 'ready'}`}
              </span>
            </div>
          )}
        </div>
      </a>
      <button
        type="button"
        aria-pressed={kit.favorite}
        aria-label={kit.favorite ? `Remove ${kit.name} from favorites` : `Add ${kit.name} to favorites`}
        onClick={() => {
          haptic();
          void updateKit(kit.id, { favorite: !kit.favorite });
        }}
        className={cx(
          'absolute top-2 right-2 grid size-8 place-items-center rounded-full backdrop-blur-md transition active:scale-75 focus-visible:opacity-100',
          kit.favorite
            ? 'bg-white/85 shadow-sm dark:bg-black/60'
            : 'bg-black/25 mouse:opacity-0 mouse:group-hover/kit:opacity-100 hover:bg-black/40',
        )}
      >
        <Heart className={cx('size-4', kit.favorite ? 'fill-accent text-accent' : 'text-white')} strokeWidth={2} />
      </button>
    </article>
  );
}

export function Progress({ value, of }: { value: number; of: number }) {
  return (
    <span role="progressbar" aria-valuenow={value} aria-valuemax={of} aria-label="Packed" className="block h-1 flex-1 overflow-hidden rounded-full bg-line">
      <span className="block h-full rounded-full bg-accent transition-[width] duration-300 ease-out" style={{ width: `${of ? (value / of) * 100 : 0}%` }} />
    </span>
  );
}
