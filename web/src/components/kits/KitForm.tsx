import { useState } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { useIsDesktop } from '../../hooks/useMediaQuery';
import { kitPath, navigate } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import type { Kit, KitFields, KitType } from '../../types';
import { plural } from '../../utils/format';
import { SEASON_OPTIONS } from '../catalogue/FilterBar';
import { SectionIcon } from '../sections/SectionPills';
import { Button } from '../ui/Button';
import { ChoicePills, Field, FieldGroup, pillClass, Segmented } from '../ui/Controls';
import { Dialog, DialogBody, DialogFooter, DialogHeader, useCloseDialog } from '../ui/Dialog';

interface KitFormProps {
  kit?: Kit;
  /** Put these in a new one straight away. */
  itemIds?: string[];
  defaultType?: KitType;
}

export function KitFormDialog({ onClose, ...props }: KitFormProps & { onClose: () => void }) {
  return (
    <Dialog label={props.kit ? 'Edit details' : 'New outfit or kit'} onClose={onClose} className="lg:w-[520px]">
      <Body {...props} />
    </Dialog>
  );
}

const OCCASIONS: Record<KitType, string[]> = {
  outfit: ['Work', 'Party', 'Date night', 'Everyday', 'Travel'],
  kit: ['Day hike', 'Overnight', 'Multi-day', 'Car camping', 'Hunt', 'Day ride', 'River day'],
};

function Body({ kit, itemIds = [], defaultType = 'outfit' }: KitFormProps) {
  const close = useCloseDialog();
  const { sections, createKit, updateKit } = useCatalogue();
  const { toast, openDialog, setSelection } = useUI();
  const isDesktop = useIsDesktop();
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<KitFields>({
    name: kit?.name ?? '',
    type: kit?.type ?? defaultType,
    description: kit?.description ?? '',
    occasion: kit?.occasion ?? '',
    season: kit?.season ?? 'all-season',
    sectionId: kit?.sectionId ?? null,
    favorite: kit?.favorite ?? false,
  });
  const change = (patch: Partial<KitFields>) => setFields((f) => ({ ...f, ...patch }));
  const noun = fields.type === 'kit' ? 'kit' : 'outfit';

  const save = async () => {
    setBusy(true);
    if (kit) {
      const ok = await updateKit(kit.id, fields);
      setBusy(false);
      if (!ok) return;
      toast('Changes saved');
      return close();
    }
    const created = await createKit(fields, itemIds);
    setBusy(false);
    if (!created) return;
    close();
    setSelection(null);
    navigate(kitPath(created.id));
    if (itemIds.length) toast(`Created ${created.name} with ${plural(itemIds.length, 'item')}`);
    else openDialog({ type: 'pick-items', kitId: created.id });
  };

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <DialogHeader title={kit ? 'Edit details' : 'New outfit or kit'} />
      <DialogBody className="space-y-5">
        <Segmented
          label="Type"
          className="flex w-full"
          value={fields.type}
          onChange={(type) => change({ type })}
          options={[
            { value: 'outfit', label: 'Outfit' },
            { value: 'kit', label: 'Gear kit' },
          ]}
        />
        <Field label="Name">
          <input
            className="field"
            required
            autoFocus={isDesktop}
            maxLength={120}
            placeholder={fields.type === 'kit' ? 'Three days in the Sierra' : 'Client dinner'}
            value={fields.name}
            onChange={(e) => change({ name: e.target.value })}
          />
        </Field>
        <div>
          <Field label="Occasion">
            <input className="field" maxLength={80} value={fields.occasion} onChange={(e) => change({ occasion: e.target.value })} />
          </Field>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {OCCASIONS[fields.type].map((occasion) => (
              <button
                key={occasion}
                type="button"
                aria-pressed={fields.occasion === occasion}
                onClick={() => change({ occasion: fields.occasion === occasion ? '' : occasion })}
                className={pillClass(fields.occasion === occasion)}
              >
                {occasion}
              </button>
            ))}
          </div>
        </div>
        <FieldGroup label="Section">
          <div className="flex flex-wrap gap-1.5">
            {sections.map((section) => {
              const on = fields.sectionId === section.id;
              return (
                <button key={section.id} type="button" aria-pressed={on} onClick={() => change({ sectionId: on ? null : section.id })} className={pillClass(on)}>
                  <SectionIcon section={section} /> {section.name}
                </button>
              );
            })}
          </div>
        </FieldGroup>
        <FieldGroup label="Season">
          <ChoicePills label="Season" options={SEASON_OPTIONS} value={fields.season} onChange={(season) => change({ season })} />
        </FieldGroup>
        <Field label="Description">
          <textarea className="field [field-sizing:content] min-h-20 resize-none" maxLength={2000} value={fields.description} onChange={(e) => change({ description: e.target.value })} />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button onClick={close}>Cancel</Button>
        <Button variant="primary" type="submit" busy={busy} disabled={!fields.name.trim()}>
          {kit ? 'Save changes' : `Create ${noun}`}
        </Button>
      </DialogFooter>
    </form>
  );
}
