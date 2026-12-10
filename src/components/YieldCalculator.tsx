'use client';

import { useState } from 'react';
import {
  UNIT_LABELS,
  WEIGHT_UNITS,
  convert,
  costPerUsableUnit,
  formatMoney,
  formatPct,
  formatQty,
  usableAfterLoss,
  type Unit,
} from '@/lib/costing';
import { parseAmount } from '@/lib/parse';
import { ErrorText, Field, Stat, UnitSelect, inputClass, tryCost } from '@/components/ui';

/** Run a yield test: what you buy, what you trim, what cooks off, and what that does to your real cost. */
export default function YieldCalculator() {
  const [item, setItem] = useState('Beef tenderloin');
  const [price, setPrice] = useState('180');
  const [ap, setAp] = useState('12');
  const [unit, setUnit] = useState<Unit>('lb');
  const [trim, setTrim] = useState('3');
  const [cook, setCook] = useState('1.5');
  const [portion, setPortion] = useState('8');
  const [portionUnit, setPortionUnit] = useState<Unit>('oz');

  const nums = {
    price: parseAmount(price),
    ap: parseAmount(ap),
    trim: parseAmount(trim) ?? 0,
    cook: parseAmount(cook) ?? 0,
    portion: parseAmount(portion),
  };
  const ready = nums.price !== null && nums.ap !== null;

  const result = ready
    ? tryCost(() => {
        const usable = usableAfterLoss({ asPurchased: nums.ap!, trimLoss: nums.trim, cookingLoss: nums.cook });
        const yieldPct = usable / nums.ap!;
        const bought = { price: nums.price!, packSize: nums.ap!, packUnit: unit, yieldPct };
        const perUnit = costPerUsableUnit(bought, unit);
        const perPortion = nums.portion ? nums.portion * costPerUsableUnit(bought, portionUnit) : null;
        const portions = nums.portion ? Math.floor(convert(usable, unit, portionUnit) / nums.portion + 1e-9) : null;
        return { usable, yieldPct, perUnit, invoicePerUnit: nums.price! / nums.ap!, perPortion, portions };
      })
    : { value: null, error: null };
  const r = result.value;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-4 rounded-xl border border-line bg-panel p-5 sm:grid-cols-4">
        <div className="col-span-2">
          <Field label="Item">
            <input className={inputClass} value={item} onChange={(e) => setItem(e.target.value)} data-testid="y-item" />
          </Field>
        </div>
        <Field label="You paid ($)">
          <input className={inputClass} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} data-testid="y-price" />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="For">
            <input className={inputClass} inputMode="decimal" value={ap} onChange={(e) => setAp(e.target.value)} data-testid="y-ap" />
          </Field>
          <Field label="Unit">
            <UnitSelect label="Purchase unit" units={WEIGHT_UNITS} value={unit} onChange={setUnit} testId="y-unit" />
          </Field>
        </div>
        <Field label={`Trim loss (${UNIT_LABELS[unit]})`} hint="Fat, skin, bones, peel">
          <input className={inputClass} inputMode="decimal" value={trim} onChange={(e) => setTrim(e.target.value)} data-testid="y-trim" />
        </Field>
        <Field label={`Cooking loss (${UNIT_LABELS[unit]})`} hint="Weight lost in the pan or oven">
          <input className={inputClass} inputMode="decimal" value={cook} onChange={(e) => setCook(e.target.value)} data-testid="y-cook" />
        </Field>
        <div className="col-span-2 grid grid-cols-2 gap-2">
          <Field label="Portion size">
            <input className={inputClass} inputMode="decimal" value={portion} onChange={(e) => setPortion(e.target.value)} data-testid="y-portion" />
          </Field>
          <Field label="Unit">
            <UnitSelect label="Portion unit" units={WEIGHT_UNITS} value={portionUnit} onChange={setPortionUnit} testId="y-portion-unit" />
          </Field>
        </div>
      </div>

      {result.error && <ErrorText testId="y-error">{result.error}</ErrorText>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Yield" value={r ? formatPct(r.yieldPct) : '—'} testId="y-yield" />
        <Stat label={`Usable ${UNIT_LABELS[unit]}`} value={r ? formatQty(r.usable) : '—'} testId="y-usable" />
        <Stat label={`Real cost / ${UNIT_LABELS[unit]}`} value={r ? formatMoney(r.perUnit) : '—'} testId="y-per-unit" />
        <Stat label="Cost per portion" value={r?.perPortion != null ? formatMoney(r.perPortion) : '—'} testId="y-per-portion" />
      </div>

      {r && (
        <p className="text-sm text-muted" data-testid="y-summary">
          The invoice says {formatMoney(r.invoicePerUnit)} per {UNIT_LABELS[unit]}, but after trim and cooking {item || 'this item'} really
          costs {formatMoney(r.perUnit)} per usable {UNIT_LABELS[unit]}
          {r.portions !== null && r.perPortion !== null
            ? `. That's ${r.portions} portions at ${formatMoney(r.perPortion)} each.`
            : '.'}{' '}
          Use {formatPct(r.yieldPct).replace('%', '')}% as the yield for this item on the Plate cost tab.
        </p>
      )}
    </div>
  );
}
