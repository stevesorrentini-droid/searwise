'use client';

import { useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { ALL_UNITS, formatMoney, UNIT_LABELS, type Unit } from '@/lib/costing';
import { AREA_LABELS, AREAS, CATEGORIES, CATEGORY_LABELS, type IngredientCategory, type Ingredient, type StorageArea } from '@/lib/ingredients';
import type { FoodCount } from '@/lib/inventory';
import { insertCount } from '@/lib/inventory-db';
import {
  sheetChoices,
  cleanAiRead,
  countLinesFor,
  importNote,
  lineOutcome,
  linesFromRead,
  MAX_AI_TEXT,
  MAX_SHEET_BYTES,
  planImport,
  similarMatch,
  type ImportLine,
  type ImportRead,
  type SheetChoice,
} from '@/lib/inventory-import';
import { parseAmount } from '@/lib/parse';
import { getSupabase } from '@/lib/supabase';
import { parseCsv, readXlsx, SpreadsheetError, toCsv, type Grid } from '@/lib/table-files';
import { useAuth } from './AuthProvider';
import SearLoader from './SearLoader';
import { attachFile, prepareFile } from './InvoiceScanner';
import { useKitchen } from './KitchenProvider';
import { useVenue } from './VenueProvider';
import { ErrorText, UnitSelect, inputClass } from './ui';
import { UploadIcon } from './UploadInventoryCard';

type Step =
  | { kind: 'pick'; error?: string }
  | { kind: 'reading'; what: string }
  | { kind: 'review'; source: string; date: string; via: 'sheet' | 'ai'; sheet?: number; error?: string };

const field = inputClass.replace('w-full ', '') + ' w-full min-w-0 py-1.5 text-sm';

/** Today as YYYY-MM-DD in the browser's own time zone. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A number field that can be blank (no price), keeping what you type ("3.") as you type it. */
function OptionalNumber({ value, onValue, label, testId }: { value: number | null; onValue: (n: number | null) => void; label: string; testId: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className={field}
      inputMode="decimal"
      aria-label={label}
      value={draft ?? (value === null ? '' : String(value))}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = parseAmount(e.target.value);
        onValue(n !== null && n >= 0 ? n : null);
      }}
      onBlur={() => setDraft(null)}
      data-testid={testId}
    />
  );
}

type Kind = 'excel' | 'csv' | 'pdf' | 'photo' | 'old-excel' | 'other';

function kindOf(file: File): Kind {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx') || name.endsWith('.xlsm') || file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'excel';
  if (name.endsWith('.xls') || file.type === 'application/vnd.ms-excel') return 'old-excel';
  if (/\.(csv|tsv|txt)$/.test(name) || file.type === 'text/csv' || file.type === 'text/plain') return 'csv';
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return 'pdf';
  if (file.type.startsWith('image/')) return 'photo';
  return 'other';
}

/** What saving a line does, in words, with a way to change it. */
function Outcome({ line, items, onMatch }: { line: ImportLine; items: Ingredient[]; onMatch: (id: string | null | undefined) => void }) {
  const outcome = lineOutcome(line, items);
  const button = 'ml-2 text-copper underline';
  if (outcome.kind === 'match') {
    const i = outcome.item;
    return (
      <p className="text-sm text-muted" data-testid="import-line-outcome">
        Counts your <span className="text-cream">{i.name}</span> ({i.pack_size} {UNIT_LABELS[i.pack_unit]} pack).
        <button type="button" className={button} onClick={() => onMatch(null)} data-testid="import-line-unmatch">
          It&apos;s a different item
        </button>
      </p>
    );
  }
  const similar = similarMatch(line, items);
  const n = outcome.input;
  return (
    <p className="text-sm text-muted" data-testid="import-line-outcome">
      New on your price list: {n.pack_size} {UNIT_LABELS[n.pack_unit]} pack{n.price > 0 ? ` at ${formatMoney(n.price)}` : ', no price yet'}.
      {similar && line.matchId !== null && (
        <button type="button" className={button} onClick={() => onMatch(similar.id)} data-testid="import-line-use-match">
          It&apos;s my {similar.name}
        </button>
      )}
    </p>
  );
}

/**
 * Bring in an old inventory: an Excel or CSV file, a Google Sheets link, or a PDF or photo the AI
 * reads. Every line is checked here first; saving adds what's new to the price list (prices of
 * what's already there are left alone) and saves the count on the day it was taken.
 */
export default function InventoryImport({ onSaved, onClose }: { onSaved: (count: FoodCount, summary: string) => void; onClose: () => void }) {
  const { session } = useAuth();
  const { ingredients, saveIngredient } = useKitchen();
  const venueId = useVenue().venue?.id ?? null;
  const [step, setStep] = useState<Step>({ kind: 'pick' });
  const [lines, setLines] = useState<ImportLine[]>([]);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [link, setLink] = useState('');
  const [saving, setSaving] = useState(false);
  /** A workbook's sheets that have an inventory on them, to pick from. */
  const [choices, setChoices] = useState<SheetChoice[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const auth = { Authorization: `Bearer ${session?.access_token ?? ''}` };

  const update = (id: string, patch: Partial<ImportLine>) => {
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    setProblems((p) => {
      if (!p[id]) return p;
      const next = { ...p };
      delete next[id];
      return next;
    });
  };

  function show(read: ImportRead, source: string, via: 'sheet' | 'ai', sheet?: number) {
    const found = linesFromRead(read);
    if (found.length === 0) return setStep({ kind: 'pick', error: `No items found in ${source}. Check it's the inventory, with a column of item names and a column of counts.` });
    track('inventory_import_read', { via, rows: found.length });
    setLines(found);
    setProblems({});
    setStep({ kind: 'review', source, date: read.date && read.date <= today() ? read.date : '', via, sheet });
  }

  /** The AI reads what Searwise can't map on its own (a PDF, a photo, an unusual sheet). */
  async function readWithAI(body: FormData, source: string) {
    setChoices([]);
    if (venueId) body.append('venue', venueId);
    setStep({ kind: 'reading', what: `Reading ${source}… A long inventory can take a minute or two.` });
    let res: Response;
    try {
      res = await fetch('/api/inventory/read', { method: 'POST', body, headers: auth });
    } catch {
      return setStep({ kind: 'pick', error: 'Lost the connection while reading. Check your signal and try again.' });
    }
    const json = (await res.json().catch(() => null)) as ({ error?: string } & Record<string, unknown>) | null;
    if (!res.ok || !json) return setStep({ kind: 'pick', error: json?.error ?? "Couldn't read that inventory. Try again." });
    show(cleanAiRead(json), source, 'ai');
  }

  /** A sheet's cells: mapped here when the columns are clear, otherwise read by the AI. */
  async function fromGrids(sheets: { name: string; rows: Grid }[], source: string) {
    const found = sheetChoices(sheets, source);
    setChoices(found.choices);
    if (found.choices.length > 0) return show(found.choices[found.pick].read, source, 'sheet', found.pick);
    const filled = (rows: Grid) => rows.filter((r) => r.some(Boolean)).length;
    const grid = [...sheets].sort((a, b) => filled(b.rows) - filled(a.rows))[0]?.rows ?? [];
    const csv = toCsv(grid.filter((r) => r.some(Boolean)));
    if (!csv.trim()) return setStep({ kind: 'pick', error: `${source} looks empty.` });
    if (csv.length > MAX_AI_TEXT) {
      return setStep({ kind: 'pick', error: "Couldn't find the item and count columns, and the sheet is too big to read another way. Give the columns headers like Item, Count, Unit and Price." });
    }
    // Nothing Searwise can map on its own: the AI reads the biggest sheet.
    const body = new FormData();
    body.append('text', csv);
    body.append('name', source);
    await readWithAI(body, source);
  }

  async function readFile(file: File) {
    const kind = kindOf(file);
    if (kind === 'old-excel') {
      return setStep({ kind: 'pick', error: 'Older Excel files (.xls) can’t be opened here. In Excel, choose File › Save As › Excel Workbook (.xlsx), then upload that.' });
    }
    if (kind === 'other') return setStep({ kind: 'pick', error: 'Use an Excel file (.xlsx), a CSV, a PDF or a photo of the sheet.' });
    track('inventory_import_started', { kind });
    if (kind === 'excel' || kind === 'csv') {
      if (file.size > MAX_SHEET_BYTES) return setStep({ kind: 'pick', error: 'That file is over 10 MB. Copy the inventory into its own file and try that.' });
      setStep({ kind: 'reading', what: `Opening ${file.name}…` });
      try {
        const sheets = kind === 'excel' ? readXlsx(new Uint8Array(await file.arrayBuffer())) : [{ name: file.name, rows: parseCsv(await file.text()) }];
        await fromGrids(sheets, file.name);
      } catch (e) {
        setStep({ kind: 'pick', error: e instanceof SpreadsheetError ? e.message : `Couldn't open ${file.name}. Save it again as .xlsx or CSV and try that.` });
      }
      return;
    }
    const prepared = await prepareFile(file);
    if ('error' in prepared) return setStep({ kind: 'pick', error: prepared.error });
    const body = new FormData();
    try {
      await attachFile(body, prepared, session?.user.id, () => setStep({ kind: 'reading', what: `Uploading ${file.name}…` }));
    } catch (e) {
      return setStep({ kind: 'pick', error: e instanceof Error ? e.message : "Couldn't upload that file. Try again." });
    }
    await readWithAI(body, file.name);
  }

  async function readLink() {
    if (!link.trim()) return setStep({ kind: 'pick', error: 'Paste the link to your Google Sheet first.' });
    track('inventory_import_started', { kind: 'google_sheets' });
    setStep({ kind: 'reading', what: 'Getting your Google Sheet…' });
    let res: Response;
    try {
      res = await fetch('/api/inventory/sheet', { method: 'POST', body: JSON.stringify({ link, venueId }), headers: { ...auth, 'Content-Type': 'application/json' } });
    } catch {
      return setStep({ kind: 'pick', error: 'Lost the connection. Check your signal and try again.' });
    }
    const json = (await res.json().catch(() => null)) as { csv?: string; error?: string } | null;
    if (!res.ok || typeof json?.csv !== 'string') return setStep({ kind: 'pick', error: json?.error ?? "Couldn't get that sheet. Try again." });
    await fromGrids([{ name: 'Google Sheet', rows: parseCsv(json.csv, ',') }], 'your Google Sheet');
  }

  async function save() {
    if (step.kind !== 'review' || !venueId) return;
    const db = getSupabase();
    if (!db) return;
    if (!step.date) return setStep({ ...step, error: 'Pick the day this inventory was taken.' });
    if (step.date > today()) return setStep({ ...step, error: 'Pick the day this inventory was taken (not a future day).' });
    const plan = planImport(lines, ingredients);
    if (Object.keys(plan.problems).length) {
      setProblems(plan.problems);
      return setStep({ ...step, error: 'Fix the lines marked below, or untick them.' });
    }
    if (plan.targets.length === 0) return setStep({ ...step, error: 'Tick at least one line to save.' });

    setSaving(true);
    const saved = new Map<string, Ingredient>();
    const failed: Record<string, string> = {};
    for (const t of plan.targets) {
      if (!t.input) continue;
      try {
        saved.set(t.key, await saveIngredient(t.input));
      } catch (e) {
        for (const id of t.lineIds) failed[id] = e instanceof Error ? e.message : "Couldn't add it. Try again.";
      }
    }
    if (Object.keys(failed).length) {
      setSaving(false);
      setProblems(failed);
      return setStep({ ...step, error: "Some new items couldn't be added, so the count isn't saved yet. Fix them and save again (the ones added are kept)." });
    }
    try {
      const countLines = countLinesFor(plan.targets, saved);
      const count = await insertCount(db, venueId, {
        countedAt: new Date(`${step.date}T12:00:00`).toISOString(),
        note: importNote(step.source),
        lines: countLines,
        sales: [],
      });
      track('inventory_imported', { lines: countLines.length, new_items: plan.newItems, matched: plan.matched });
      const parts = [`${countLines.length} item${countLines.length === 1 ? '' : 's'} counted`];
      if (plan.newItems) parts.push(`${plan.newItems} new on your price list`);
      onSaved(count, `Imported the inventory: ${parts.join(', ')}.`);
    } catch (e) {
      setStep({ ...step, error: `The items are on your price list, but the count couldn't be saved: ${e instanceof Error ? e.message : 'try again'}.` });
    } finally {
      setSaving(false);
    }
  }

  const ticked = lines.filter((l) => l.include);
  const plan = step.kind === 'review' ? planImport(lines, ingredients) : null;

  return (
    <section aria-label="Upload an inventory" className="flex flex-col gap-4 rounded-xl border border-copper/40 bg-panel p-5" data-testid="import-panel">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-serif text-2xl text-cream">Upload an inventory</h2>
        <button type="button" onClick={onClose} disabled={saving} className="min-h-11 px-2 text-sm text-muted underline" data-testid="import-close">
          Close
        </button>
      </div>

      {step.kind === 'pick' && (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">
            Your last count from Excel, a CSV, a PDF or a photo of the sheet. Searwise finds the items, counts and prices, and you check every line before
            anything is saved.
          </p>
          <label
            className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-copper/60 bg-copper/5 p-4 text-center hover:bg-copper/10"
            data-testid="import-drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) void readFile(f);
            }}
          >
            <UploadIcon className="size-7 text-copper" />
            <span className="text-sm font-medium text-cream">Choose a file, or drop it here</span>
            <span className="text-xs text-muted">Excel (.xlsx), CSV, PDF or a photo</span>
          <input
            ref={fileInput}
            type="file"
            className="sr-only"
            accept=".xlsx,.xlsm,.xls,.csv,.tsv,.txt,.pdf,image/jpeg,image/png,image/webp,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void readFile(f);
            }}
            data-testid="import-file"
          />
          </label>
          <div className="flex flex-col gap-2">
            <label className="text-sm text-muted" htmlFor="import-link">
              Or paste a Google Sheets link (shared as &ldquo;Anyone with the link&rdquo;)
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="import-link"
                className={inputClass}
                type="url"
                inputMode="url"
                placeholder="https://docs.google.com/spreadsheets/d/…"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                data-testid="import-link"
              />
              <button type="button" onClick={() => void readLink()} className="min-h-11 shrink-0 rounded-md bg-copper px-4 text-sm font-medium text-ink" data-testid="import-link-go">
                Get the sheet
              </button>
            </div>
          </div>
          {step.error && <ErrorText testId="import-error">{step.error}</ErrorText>}
        </div>
      )}

      {step.kind === 'reading' && (
        <SearLoader label={step.what} hint="A long list can take a minute." testId="import-reading" />
      )}

      {step.kind === 'review' && plan && (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted" data-testid="import-summary">
            {step.source} · {lines.length} line{lines.length === 1 ? '' : 's'} · {plan.matched} on your price list · {plan.newItems} new
            {step.via === 'ai' ? ' · read by AI, so check the numbers' : ''}
          </p>
          {choices.length > 1 && step.sheet !== undefined && (
            <label className="flex flex-col gap-1.5 text-sm sm:max-w-md">
              <span className="text-muted">This file has {choices.length} sheets with items. Which one is the count?</span>
              <select
                className={inputClass}
                value={step.sheet}
                onChange={(e) => {
                  const i = Number(e.target.value);
                  show(choices[i].read, step.source, 'sheet', i);
                }}
                data-testid="import-sheet"
              >
                {choices.map((c, i) => (
                  <option key={c.name} value={i}>
                    {c.name} ({c.read.rows.length} items)
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="text-muted">Inventory taken on</span>
              <input type="date" className={inputClass} value={step.date} max={today()} onChange={(e) => setStep({ ...step, date: e.target.value, error: undefined })} data-testid="import-date" />
            </label>
            <p className="text-xs text-muted sm:col-span-2 sm:self-end">
              Saved as a count on that day. Prices already on your price list stay as they are; this count keeps the prices from the file.
            </p>
          </div>

          <ul className="flex flex-col gap-3">
            {lines.map((l) => (
              <li key={l.id} className={'flex flex-col gap-2 rounded-lg border p-3 ' + (l.include ? 'border-line' : 'border-line/50 opacity-80')} data-testid="import-line">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-3 size-5 accent-copper"
                    checked={l.include}
                    onChange={(e) => update(l.id, { include: e.target.checked })}
                    aria-label={`Save ${l.name}`}
                    data-testid="import-line-include"
                  />
                  <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-12">
                    <input className={field + ' col-span-2 sm:col-span-4'} aria-label="Item" value={l.name} onChange={(e) => update(l.id, { name: e.target.value, matchId: undefined })} data-testid="import-line-name" />
                    <div className="sm:col-span-2">
                      <OptionalNumber value={l.quantity} onValue={(n) => update(l.id, { quantity: n ?? 0 })} label={`Count of ${l.name}`} testId="import-line-qty" />
                    </div>
                    <select
                      className={field + ' sm:col-span-2'}
                      aria-label={`Counted in, for ${l.name}`}
                      value={l.countUnit}
                      onChange={(e) => update(l.id, { countUnit: e.target.value as ImportLine['countUnit'] })}
                      data-testid="import-line-unit"
                    >
                      <option value="pack">packs / cases</option>
                      {ALL_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {UNIT_LABELS[u]}
                        </option>
                      ))}
                    </select>
                    <div className="sm:col-span-2">
                      <OptionalNumber value={l.price} onValue={(price) => update(l.id, { price })} label={`Price per ${l.countUnit === 'pack' ? 'pack' : UNIT_LABELS[l.countUnit]} of ${l.name}`} testId="import-line-price" />
                    </div>
                    <select className={field + ' sm:col-span-2'} aria-label={`Category of ${l.name}`} value={l.category} onChange={(e) => update(l.id, { category: e.target.value as IngredientCategory })} data-testid="import-line-category">
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {CATEGORY_LABELS[c]}
                        </option>
                      ))}
                    </select>
                    {l.countUnit === 'pack' && (
                      <>
                        <div className="sm:col-span-2">
                          <OptionalNumber value={l.packSize} onValue={(packSize) => update(l.id, { packSize: packSize && packSize > 0 ? packSize : null })} label={`Pack size of ${l.name}`} testId="import-line-pack" />
                        </div>
                        <div className="sm:col-span-2">
                          <UnitSelect label={`Pack unit of ${l.name}`} value={(l.packUnit ?? 'each') as Unit} onChange={(packUnit) => update(l.id, { packUnit })} testId="import-line-pack-unit" />
                        </div>
                      </>
                    )}
                    <select
                      className={field + ' col-span-2 sm:col-span-3'}
                      aria-label={`Where ${l.name} is kept`}
                      value={l.area ?? ''}
                      onChange={(e) => update(l.id, { area: (e.target.value || null) as StorageArea | null })}
                      data-testid="import-line-area"
                    >
                      <option value="">Not placed yet</option>
                      {AREAS.map((a) => (
                        <option key={a} value={a}>
                          {AREA_LABELS[a]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex flex-col gap-1 pl-8">
                  <p className="text-xs text-muted">
                    Counted {l.quantity} {l.countUnit === 'pack' ? (l.packSize && l.packUnit ? `× ${l.packSize} ${UNIT_LABELS[l.packUnit]} pack` : 'packs') : UNIT_LABELS[l.countUnit]}
                    {l.price !== null ? ` at ${formatMoney(l.price)} each` : ''}
                  </p>
                  <Outcome line={l} items={ingredients} onMatch={(matchId) => update(l.id, { matchId })} />
                  {l.note && (
                    <p className="text-xs text-copper" data-testid="import-line-note">
                      {l.note}
                    </p>
                  )}
                  {problems[l.id] && <ErrorText testId="import-line-problem">{problems[l.id]}</ErrorText>}
                </div>
              </li>
            ))}
          </ul>
          {step.error && <ErrorText testId="import-save-error">{step.error}</ErrorText>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void save()} disabled={saving} className="min-h-11 rounded-md bg-copper px-4 text-sm font-medium text-ink disabled:opacity-60" data-testid="import-save">
              {saving ? 'Saving…' : `Save count of ${ticked.length} item${ticked.length === 1 ? '' : 's'}`}
            </button>
            <button type="button" onClick={() => setStep({ kind: 'pick' })} disabled={saving} className="min-h-11 rounded-md border border-line px-4 text-sm text-muted">
              Use a different file
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
