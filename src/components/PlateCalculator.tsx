'use client';

import { useState } from 'react';
import { costPerUsableUnit, formatMoney, type Unit } from '@/lib/costing';
import { parseAmount } from '@/lib/parse';
import { ErrorText, Field, PricePanel, UnitSelect, inputClass, tryCost } from '@/components/ui';

interface Row {
  id: string;
  name: string;
  price: string;
  packSize: string;
  packUnit: Unit;
  yieldPct: string;
  qty: string;
  unit: Unit;
}

/** Example plate. Prices are for illustration only. */
const EXAMPLE: Row[] = [
  { id: 'r1', name: 'Salmon (whole fish)', price: '85', packSize: '10', packUnit: 'lb', yieldPct: '62', qty: '6', unit: 'oz' },
  { id: 'r2', name: 'Asparagus', price: '3.50', packSize: '1', packUnit: 'lb', yieldPct: '55', qty: '4', unit: 'oz' },
  { id: 'r3', name: 'Jasmine rice', price: '25', packSize: '25', packUnit: 'lb', yieldPct: '100', qty: '3', unit: 'oz' },
  { id: 'r4', name: 'Butter', price: '4.80', packSize: '1', packUnit: 'lb', yieldPct: '100', qty: '1', unit: 'oz' },
  { id: 'r5', name: 'Lemon', price: '18', packSize: '40', packUnit: 'each', yieldPct: '100', qty: '0.5', unit: 'each' },
];

const BLANK = (id: string): Row => ({
  id,
  name: '',
  price: '',
  packSize: '',
  packUnit: 'lb',
  yieldPct: '100',
  qty: '',
  unit: 'oz',
});

type RowResult = { cost: number | null; error: string | null; empty: boolean };

function costRow(row: Row): RowResult {
  const price = parseAmount(row.price);
  const packSize = parseAmount(row.packSize);
  const yieldPct = parseAmount(row.yieldPct);
  const qty = parseAmount(row.qty);
  if (price === null || packSize === null || qty === null) return { cost: null, error: null, empty: true };
  const label = row.name || 'This ingredient';
  const { value, error } = tryCost(
    () => qty * costPerUsableUnit({ price, packSize, packUnit: row.packUnit, yieldPct: (yieldPct ?? 100) / 100 }, row.unit),
  );
  return { cost: value, error: error ? `${label}: ${error}` : null, empty: false };
}

export default function PlateCalculator() {
  const [dish, setDish] = useState('Seared salmon');
  const [rows, setRows] = useState<Row[]>(EXAMPLE);
  const [target, setTarget] = useState('30');
  const [menuPrice, setMenuPrice] = useState('28');
  const [nextId, setNextId] = useState(1);

  const update = (id: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const remove = (id: string) => setRows((rs) => rs.filter((r) => r.id !== id));
  const add = () => {
    setRows((rs) => [...rs, BLANK(`new-${nextId}`)]);
    setNextId((n) => n + 1);
  };
  const clear = () => {
    setDish('');
    setRows([BLANK('new-0')]);
    setMenuPrice('');
  };

  const results = rows.map(costRow);
  const filled = results.filter((r) => !r.empty);
  const hasError = filled.some((r) => r.error);
  const total = filled.length > 0 && !hasError ? filled.reduce((t, r) => t + (r.cost ?? 0), 0) : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="sm:w-80">
          <Field label="Dish">
            <input className={inputClass} value={dish} onChange={(e) => setDish(e.target.value)} data-testid="dish" />
          </Field>
        </div>
        <button
          type="button"
          onClick={clear}
          className="min-h-11 self-start rounded-md border border-line px-4 text-sm text-muted hover:border-copper hover:text-cream sm:self-auto"
          data-testid="clear"
        >
          Start a blank plate
        </button>
      </div>

      <ul className="flex flex-col gap-3" aria-label="Ingredients">
        {rows.map((row, i) => {
          const r = results[i];
          return (
            <li key={row.id} className="rounded-xl border border-line bg-panel p-4" data-testid="ingredient">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-12 lg:items-end">
                <div className="col-span-2 sm:col-span-4 lg:col-span-3">
                  <Field label="Ingredient">
                    <input
                      className={inputClass}
                      value={row.name}
                      placeholder="e.g. Short rib"
                      onChange={(e) => update(row.id, { name: e.target.value })}
                      data-testid="ing-name"
                    />
                  </Field>
                </div>
                <div className="lg:col-span-2">
                  <Field label="You pay ($)">
                    <input className={inputClass} inputMode="decimal" value={row.price} onChange={(e) => update(row.id, { price: e.target.value })} data-testid="ing-price" />
                  </Field>
                </div>
                <div className="lg:col-span-1">
                  <Field label="For">
                    <input className={inputClass} inputMode="decimal" value={row.packSize} onChange={(e) => update(row.id, { packSize: e.target.value })} data-testid="ing-pack" />
                  </Field>
                </div>
                <div className="lg:col-span-1">
                  <Field label="Unit">
                    <UnitSelect label="Pack unit" value={row.packUnit} onChange={(u) => update(row.id, { packUnit: u })} testId="ing-pack-unit" />
                  </Field>
                </div>
                <div className="lg:col-span-1">
                  <Field label="Yield %">
                    <input className={inputClass} inputMode="decimal" value={row.yieldPct} onChange={(e) => update(row.id, { yieldPct: e.target.value })} data-testid="ing-yield" />
                  </Field>
                </div>
                <div className="lg:col-span-1">
                  <Field label="On plate">
                    <input className={inputClass} inputMode="decimal" value={row.qty} onChange={(e) => update(row.id, { qty: e.target.value })} data-testid="ing-qty" />
                  </Field>
                </div>
                <div className="lg:col-span-1">
                  <Field label="Unit">
                    <UnitSelect label="Portion unit" value={row.unit} onChange={(u) => update(row.id, { unit: u })} testId="ing-unit" />
                  </Field>
                </div>
                <div className="col-span-2 flex items-center justify-between gap-2 lg:col-span-2 lg:flex-col lg:items-end">
                  <span className="text-lg font-semibold tabular-nums text-cream" data-testid="ing-cost">
                    {r.cost !== null ? formatMoney(r.cost) : '—'}
                  </span>
                  <button
                    type="button"
                    onClick={() => remove(row.id)}
                    className="min-h-11 text-xs text-muted underline hover:text-cream"
                    aria-label={`Remove ${row.name || 'ingredient'}`}
                  >
                    Remove
                  </button>
                </div>
              </div>
              {r.error && <div className="mt-2"><ErrorText testId="ing-error">{r.error}</ErrorText></div>}
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        onClick={add}
        className="min-h-11 self-start rounded-md border border-copper/60 px-4 text-sm text-copper hover:bg-copper/10"
        data-testid="add-ingredient"
      >
        + Add ingredient
      </button>

      <PricePanel cost={total} dish={dish} target={target} onTarget={setTarget} menuPrice={menuPrice} onMenuPrice={setMenuPrice} />
    </div>
  );
}
