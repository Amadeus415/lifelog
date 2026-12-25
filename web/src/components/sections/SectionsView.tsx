import { ArrowDown, ArrowUp, Ellipsis, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { sectionPath } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import type { Section } from '../../types';
import { plural } from '../../utils/format';
import { follow } from '../layout/Rail';
import { OfflineNote } from '../layout/OfflineNote';
import { TopBar } from '../layout/TopBar';
import { Button, IconButton } from '../ui/Button';
import { Menu, MenuDivider, MenuItem } from '../ui/Menu';
import { Photo } from '../ui/Photo';
import { SectionIcon } from './SectionPills';

export function SectionsView() {
  const { sections, status } = useCatalogue();
  const { openDialog } = useUI();
  const create = () => openDialog({ type: 'section-form' });
  return (
    <>
      <div className="lg:hidden">
        <TopBar />
      </div>
      <OfflineNote className="hidden lg:flex" />
      <main className="px-4 pb-32 lg:px-10 lg:pb-20">
        <div className="flex items-end justify-between gap-4 pt-6 pb-5 lg:pt-12 lg:pb-8">
          <div>
            <h1 className="title text-[2rem] lg:text-[2.75rem]">Sections</h1>
            <p className="mt-1.5 text-ink-3">One item can live in as many as you like.</p>
          </div>
          <Button icon={Plus} onClick={create}>
            <span className="max-lg:hidden">New section</span>
            <span className="lg:hidden">New</span>
          </Button>
        </div>
        <div className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fill,minmax(330px,1fr))]">
          {status === 'loading'
            ? [0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton aspect-[5/3] rounded-2xl" />)
            : sections.map((section, i) => <SectionCard key={section.id} section={section} first={i === 0} last={i === sections.length - 1} />)}
        </div>
      </main>
    </>
  );
}

function SectionCard({ section, first, last }: { section: Section; first: boolean; last: boolean }) {
  const { removeSection, moveSection } = useCatalogue();
  const { openDialog, confirm, toast } = useUI();

  const remove = async () => {
    const ok = await confirm({
      title: `Delete ${section.name}?`,
      body: section.itemCount ? `Its ${plural(section.itemCount, 'item')} stay in your catalogue and their other sections.` : 'It has no items.',
      confirmLabel: 'Delete section',
    });
    if (ok && (await removeSection(section.id))) toast(`Deleted ${section.name}`);
  };

  return (
    <article className="group/section relative">
      <a href={sectionPath(section.slug)} onClick={follow(sectionPath(section.slug))} aria-label={section.name} className="block rounded-2xl">
        <div className="grid aspect-[3/1] grid-cols-4 gap-0.5 overflow-hidden rounded-2xl">
          {[0, 1, 2, 3].map((i) => {
            const src = section.previewPhotos[i];
            return (
              <span key={i} className="grid min-w-0 place-items-center overflow-hidden bg-stage">
                {src ? (
                  <Photo src={src} className="duration-500 mouse:group-hover/section:scale-[1.03]" />
                ) : (
                  i === 0 && <SectionIcon section={section} className="size-6" />
                )}
              </span>
            );
          })}
        </div>
      </a>
      <div className="flex items-start gap-2 pt-2 pl-0.5">
        <a href={sectionPath(section.slug)} onClick={follow(sectionPath(section.slug))} className="min-w-0 flex-1 pt-1.5" tabIndex={-1}>
          <span className="flex items-center gap-2">
            <SectionIcon section={section} className="size-[1.15rem]" />
            <h2 className="truncate text-base font-medium">{section.name}</h2>
            <span className="text-ink-3 tabular-nums">{section.itemCount}</span>
          </span>
          {section.description && <span className="mt-0.5 line-clamp-2 text-[0.8125rem] text-pretty text-ink-3">{section.description}</span>}
        </a>
      <Menu trigger={(props) => <IconButton icon={Ellipsis} label={`Options for ${section.name}`} {...props} />}>
        <MenuItem icon={Pencil} onSelect={() => openDialog({ type: 'section-form', section })}>
          Edit section
        </MenuItem>
        <MenuItem icon={ArrowUp} disabled={first} onSelect={() => void moveSection(section.id, -1)}>
          Move earlier
        </MenuItem>
        <MenuItem icon={ArrowDown} disabled={last} onSelect={() => void moveSection(section.id, 1)}>
          Move later
        </MenuItem>
        <MenuDivider />
        <MenuItem icon={Trash2} danger onSelect={() => void remove()}>
          Delete section
        </MenuItem>
      </Menu>
      </div>
    </article>
  );
}
