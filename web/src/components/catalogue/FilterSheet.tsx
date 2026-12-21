import { CLEAR_FILTERS, useFilteredItems } from '../../hooks/useFilteredItems';
import { setParams } from '../../hooks/useRouter';
import { plural } from '../../utils/format';
import { useCatalogue } from '../../hooks/useCatalogue';
import { SectionPills } from '../sections/SectionPills';
import { Button } from '../ui/Button';
import { ChoicePills, FieldGroup } from '../ui/Controls';
import { Dialog, DialogBody, DialogFooter, DialogHeader, useCloseDialog } from '../ui/Dialog';
import { MatchToggle, SEASON_OPTIONS, SORT_OPTIONS, STATUS_OPTIONS } from './FilterBar';

export function FilterSheet({ onClose }: { onClose: () => void }) {
  return (
    <Dialog label="Filters" onClose={onClose}>
      <Body />
    </Dialog>
  );
}

const ANY = { value: 'any' as const, label: 'Any' };

function Body() {
  const close = useCloseDialog();
  const { sections } = useCatalogue();
  const { filters, items } = useFilteredItems();
  const set = (patch: Record<string, string | null>) => setParams(patch, { replace: true });

  return (
    <>
      <DialogHeader title="Filters" />
      <DialogBody className="space-y-6">
        <FieldGroup label="Sections" action={filters.sections.length > 1 && <MatchToggle filters={filters} />}>
          <SectionPills
            value={sections.filter((s) => filters.sections.includes(s.slug)).map((s) => s.id)}
            onChange={(ids) =>
              set({
                section: sections.filter((s) => ids.includes(s.id)).map((s) => s.slug).join(','),
                ...(ids.length < 2 && { match: null }),
              })
            }
          />
        </FieldGroup>
        <FieldGroup label="Season">
          <ChoicePills label="Season" value={filters.season ?? 'any'} options={[ANY, ...SEASON_OPTIONS]} onChange={(v) => set({ season: v === 'any' ? null : v })} />
        </FieldGroup>
        <FieldGroup label="Status">
          <ChoicePills label="Status" value={filters.status ?? 'any'} options={[{ ...ANY, label: 'Any but archived' }, ...STATUS_OPTIONS]} onChange={(v) => set({ status: v === 'any' ? null : v })} />
        </FieldGroup>
        <FieldGroup label="Sort">
          <ChoicePills label="Sort" value={filters.sort} options={SORT_OPTIONS} onChange={(v) => set({ sort: v === 'newest' ? null : v })} />
        </FieldGroup>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" className="mr-auto" onClick={() => set(CLEAR_FILTERS)}>
          Clear all
        </Button>
        <Button variant="primary" onClick={close}>
          Show {plural(items.length, 'item')}
        </Button>
      </DialogFooter>
    </>
  );
}
