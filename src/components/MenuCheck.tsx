'use client';

import { useMemo, useState } from 'react';
import { track } from '@/lib/analytics';
import { formatMoney } from '@/lib/costing';
import { COURSES, cleanCourse, type Course } from '@/lib/dishes';
import { MENU_LISTS, checkMenu, listCounts, listLabel, type MenuCheck as MenuCheckResult, type MenuList, type MenuRow } from '@/lib/menu-check';
import { parseAmount } from '@/lib/parse';
import { download, toExcel, toPdf } from '@/lib/export-files';
import { menuReport } from '@/lib/menu-report';
import { useKitchen } from './KitchenProvider';
import { useVenue } from './VenueProvider';
import { ErrorText, Stat, inputClass } from './ui';

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

/** Plates sold for one dish. Saves when the field loses focus, so typing never fights a save. */
function SoldInput({ row }: { row: MenuRow }) {
  const { saveDish } = useKitchen();
  const saved = row.dish.sold ?? '';
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const value = draft ?? saved;

  async function commit() {
    if (draft === null || draft.trim() === saved.trim()) {
      setDraft(null);
      return;
    }
    const n = parseAmount(draft);
    if (draft.trim() !== '' && (n === null || n < 0 || n > 1000000)) {
      setError('Enter plates sold as a number, or leave it blank.');
      return;
    }
    setError('');
    try {
      await saveDish({ ...row.dish, sold: draft.trim() });
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.');
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <input
        className={inputClass + ' w-24'}
        inputMode="numeric"
        aria-label={`Plates sold of ${row.dish.name}`}
        placeholder="—"
        value={value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        data-testid="menu-sold"
      />
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}

/** Which course a dish is, and whether it's a signature. Saves straight away. */
function MenuPlace({ row }: { row: MenuRow }) {
  const { saveDish } = useKitchen();
  const [error, setError] = useState('');
  const name = row.dish.name || 'Untitled dish';

  async function save(patch: { course?: Course | null; signature?: boolean }) {
    setError('');
    try {
      await saveDish({ ...row.dish, ...patch });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.');
    }
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
      <label className="flex items-center gap-2">
        Course
        <select
          className={inputClass + ' w-auto py-1 text-xs'}
          value={cleanCourse(row.dish.course) ?? ''}
          onChange={(e) => {
            const course = cleanCourse(e.target.value);
            track('menu_course_set', { course: course ?? 'none' });
            void save({ course });
          }}
          aria-label={`${name}: course`}
          data-testid="menu-course"
        >
          <option value="">Not set (full menu only)</option>
          {COURSES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={row.dish.signature === true}
          onChange={(e) => {
            track('menu_signature_set', { on: e.target.checked });
            void save({ signature: e.target.checked });
          }}
          aria-label={`${name}: signature dish`}
          data-testid="menu-signature"
        />
        Signature dish
      </label>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}

/** What to say when a list has nothing on it yet. */
const EMPTY_LIST: Record<Exclude<MenuList, 'full'>, string> = {
  signature: 'No signature dishes yet. Tick "Signature dish" on any dish in the full menu.',
  starter: "No starters yet. Set a dish's course to Starter in the full menu.",
  main: "No mains yet. Set a dish's course to Main in the full menu.",
  side: "No sides yet. Set a dish's course to Side in the full menu.",
  dessert: "No desserts yet. Set a dish's course to Dessert in the full menu.",
};

/** The list shown, as Excel or PDF: made in the browser, so it's instant. */
function MenuDownload({ check, list }: { check: MenuCheckResult; list: MenuList }) {
  const { venue } = useVenue();
  const [busy, setBusy] = useState(false);
  const go = async (format: 'xlsx' | 'pdf') => {
    setBusy(true);
    try {
      const report = menuReport(check, list, venue?.name ?? '');
      download(format === 'xlsx' ? await toExcel(report) : await toPdf(report), `${report.fileName}.${format}`);
      track('menu_exported', { format, list });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="menu-download">
      <span className="text-muted">Download {list === 'full' ? 'the menu' : 'this list'}:</span>
      <button type="button" disabled={busy} onClick={() => void go('xlsx')} className="min-h-9 rounded-md border border-line px-3 text-cream hover:border-copper" data-testid="export-menu-xlsx">
        Excel
      </button>
      <button type="button" disabled={busy} onClick={() => void go('pdf')} className="min-h-9 rounded-md border border-line px-3 text-cream hover:border-copper" data-testid="export-menu-pdf">
        PDF
      </button>
    </div>
  );
}

export default function MenuCheck() {
  const { dishes, costContext } = useKitchen();
  const [list, setList] = useState<MenuList>('full');
  const check = useMemo(() => checkMenu(dishes, costContext, list), [dishes, costContext, list]);
  const counts = useMemo(() => listCounts(dishes), [dishes]);

  if (counts.full === 0) {
    return (
      <p className="rounded-xl border border-line bg-panel p-5 text-sm text-muted" data-testid="menu-empty">
        Save a dish on Plate cost and it shows up here, with its food cost % and the price that hits your target.
      </p>
    );
  }

  function pickList(next: MenuList) {
    setList(next);
    track('menu_list_viewed', { list: next, dishes: counts[next] });
  }

  const tabs = (
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Menu lists" data-testid="menu-lists">
      {MENU_LISTS.map((m) => {
        const on = list === m.key;
        return (
          <button
            key={m.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => pickList(m.key)}
            className={
              'rounded-lg border px-3 py-1.5 text-sm ' +
              (on ? 'border-copper bg-copper/15 text-cream' : 'border-line text-muted hover:text-cream')
            }
            data-testid={`menu-list-${m.key}`}
          >
            {m.label} <span className="tabular-nums text-muted">{counts[m.key]}</span>
          </button>
        );
      })}
    </div>
  );

  if (list !== 'full' && check.rows.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        {tabs}
        <p className="rounded-xl border border-line bg-panel p-5 text-sm text-muted" data-testid="menu-list-empty">
          {EMPTY_LIST[list]}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {tabs}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Dishes" value={String(check.rows.length)} testId="menu-count" />
        <Stat label="Over target" value={String(check.over)} testId="menu-over" />
        <Stat
          label={check.weighted ? 'Menu food cost (by sales)' : 'Menu food cost (average)'}
          value={check.menuPct === null ? '—' : pct(check.menuPct)}
          testId="menu-pct"
        />
        <Stat label="Repricing adds, per plate" value={check.over ? formatMoney(check.repriceGain) : '—'} testId="menu-gain" />
      </div>

      <MenuDownload check={check} list={list} />

      <p className="text-sm text-muted">
        {list === 'full' ? 'Every dish' : listLabel(list)}, worst food cost % first. Enter plates sold from your POS for the same
        period to see which dishes are Stars, Plowhorses, Puzzles and Dogs{list === 'full' ? '' : ', compared within this list'}. Set
        each dish&apos;s course and tick its signatures to split the menu into lists.
      </p>

      <ul className="flex flex-col gap-3" aria-label="Menu dishes">
        {check.rows.map((r) => {
          const over = r.status === 'Over target';
          return (
            <li key={r.dish.id} className="rounded-xl border border-line bg-panel p-4" data-testid="menu-row">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-cream" data-testid="menu-name">
                    {r.dish.name || 'Untitled dish'}
                  </div>
                  <div className="mt-1 text-sm text-muted">
                    Cost {r.cost === null ? '—' : formatMoney(r.cost)} · Price {r.price === null ? '—' : formatMoney(r.price)} · Target{' '}
                    {pct(r.target)}
                    {r.targetIsDefault ? ' (default)' : ''}
                  </div>
                </div>
                <div className="flex items-start gap-4">
                  <div className="text-right">
                    <div className={'text-xl font-semibold tabular-nums ' + (over ? 'text-bad' : r.pct === null ? 'text-muted' : 'text-good')} data-testid="menu-row-pct">
                      {r.pct === null ? '—' : pct(r.pct)}
                    </div>
                    {r.status && (
                      <div className={'text-xs ' + (over ? 'text-bad' : 'text-good')} data-testid="menu-status">
                        {r.status}
                      </div>
                    )}
                  </div>
                  <SoldInput row={r} />
                </div>
              </div>

              {r.costProblem && (
                <div className="mt-2">
                  <ErrorText testId="menu-problem">{r.costProblem}</ErrorText>
                </div>
              )}
              {r.cost !== null && r.price === null && (
                <p className="mt-2 text-sm text-muted" data-testid="menu-no-price">
                  No menu price yet. At target it would be {formatMoney(r.suggested!)}.
                </p>
              )}
              {over && (
                <p className="mt-2 text-sm text-cream" data-testid="menu-fix">
                  Price it at {formatMoney(r.suggested!)} to hit {pct(r.target)}.
                </p>
              )}
              {r.group && (
                <p className="mt-2 text-sm" data-testid="menu-group">
                  <span className="font-medium text-copper">{r.group}.</span> <span className="text-muted">{r.advice}</span>
                </p>
              )}
              <MenuPlace row={r} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
