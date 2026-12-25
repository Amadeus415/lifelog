import { useEffect, useId, useState } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { usePreferences } from '../../hooks/usePreferences';
import type { ItemFields } from '../../types';
import { parseWeight, weightInputValue } from '../../utils/format';
import { SEASON_OPTIONS } from '../catalogue/FilterBar';
import { ChoicePills, Field, FieldGroup } from '../ui/Controls';

export const EMPTY_ITEM: ItemFields = {
  title: '', notes: '', brand: '', color: '', size: '', weightGrams: null, season: 'all-season', tags: [], sectionIds: [],
};

type Details = Pick<ItemFields, 'brand' | 'color' | 'size' | 'weightGrams' | 'season' | 'notes'>;

/** Everything about an item beyond its title, sections and tags. Shared by adding and editing. */
export function ItemDetailFields({ value, onChange }: { value: Details; onChange: (patch: Partial<Details>) => void }) {
  const { brands, colors } = useCatalogue();
  const id = useId();
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Brand">
          <input className="field" maxLength={100} list={`${id}-brands`} value={value.brand} onChange={(e) => onChange({ brand: e.target.value })} />
        </Field>
        <Field label="Color">
          <input className="field" maxLength={60} list={`${id}-colors`} value={value.color} onChange={(e) => onChange({ color: e.target.value })} />
        </Field>
        <Field label="Size">
          <input className="field" maxLength={40} value={value.size} onChange={(e) => onChange({ size: e.target.value })} />
        </Field>
        <WeightInput grams={value.weightGrams} onChange={(weightGrams) => onChange({ weightGrams })} />
        <datalist id={`${id}-brands`}>{brands.map((b) => <option key={b} value={b} />)}</datalist>
        <datalist id={`${id}-colors`}>{colors.map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      <FieldGroup label="Season">
        <ChoicePills label="Season" options={SEASON_OPTIONS} value={value.season} onChange={(season) => onChange({ season })} />
      </FieldGroup>
      <Field label="Notes">
        <textarea
          className="field [field-sizing:content] min-h-20 resize-none"
          maxLength={4000}
          placeholder="Fit, care, where it’s stored"
          value={value.notes}
          onChange={(e) => onChange({ notes: e.target.value })}
        />
      </Field>
    </div>
  );
}

/** Takes a number in the current unit, or anything like "1.2 kg" or "2 lb 3 oz". Stores grams. */
function WeightInput({ grams, onChange }: { grams: number | null; onChange: (grams: number | null) => void }) {
  const { unit, toggleUnit } = usePreferences();
  const [text, setText] = useState(() => weightInputValue(grams, unit));

  // Switching units restates the same weight.
  useEffect(() => {
    setText(weightInputValue(grams, unit));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unit]);

  return (
    <div>
      <label className="mb-1.5 block text-[0.8125rem] font-medium text-ink-2" htmlFor="item-weight">
        Weight
      </label>
      <div className="field flex items-center !py-0 !pr-1">
        <input
          id="item-weight"
          className="min-w-0 flex-1 bg-transparent py-2 tabular-nums"
          inputMode="decimal"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            onChange(parseWeight(e.target.value, unit));
          }}
          onBlur={() => setText(weightInputValue(grams, unit))}
        />
        <button
          type="button"
          onClick={toggleUnit}
          title="Switch units"
          aria-label={`Unit: ${unit}. Switch units`}
          className="grid h-9 min-w-11 lg:h-7 lg:min-w-9 place-items-center rounded-md bg-hover text-xs font-medium text-ink-2 hover:text-ink"
        >
          {unit}
        </button>
      </div>
    </div>
  );
}
