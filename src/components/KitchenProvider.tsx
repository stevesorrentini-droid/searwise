'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getSupabase } from '@/lib/supabase';
import { markVenuePicked } from '@/lib/venues';
import { track } from '@/lib/analytics';
import {
  deleteIngredient as dbDeleteIngredient,
  insertIngredient,
  listIngredients,
  moveGuestIngredients,
  normalizeIngredient,
  updateIngredient,
  validateIngredient,
  type Ingredient,
  type IngredientInput,
} from '@/lib/ingredients';
import { context, deleteDish as dbDeleteDish, listDishes, moveGuestDishes, newId, saveDish as dbSaveDish, type CostContext, type Dish } from '@/lib/dishes';
import { useAuth } from './AuthProvider';
import { useCanEdit, useVenue } from './VenueProvider';

/**
 * The kitchen's ingredient price list and saved dishes.
 * Signed out: kept in this tab (session storage), like Shakewise's guest price list.
 * Signed in: kept in the open venue. On the first load after signing in, anything made as a guest
 * moves into the venue (same ids, so dishes stay linked to their ingredients).
 */
interface KitchenState {
  mode: 'guest' | 'account';
  status: 'ready' | 'loading' | 'error';
  error: string | null;
  ingredients: Ingredient[];
  ingredientMap: Map<string, Ingredient>;
  /** Dishes and sub-recipes. */
  dishes: Dish[];
  /** Everything a dish line can follow, for costing. */
  costContext: CostContext;
  /** "Moved 3 ingredients and 1 dish into Test Kitchen." Shown once after signing in. */
  notice: string | null;
  dismissNotice: () => void;
  saveIngredient: (input: IngredientInput) => Promise<Ingredient>;
  deleteIngredient: (id: string) => Promise<void>;
  saveDish: (dish: Dish) => Promise<void>;
  deleteDish: (id: string) => Promise<void>;
  /** False for Staff in a venue they were invited into: they see everything and count, nothing else. */
  canEdit: boolean;
}

/** What Staff hear when a change isn't theirs to make (the database refuses it anyway). */
export const STAFF_ONLY = 'Staff can see ingredients and dishes and count inventory. The owner or a Manager changes them.';

const GUEST_INGREDIENTS = 'searwise:guest-ingredients';
const GUEST_DISHES = 'searwise:guest-dishes';

function readGuest<T>(key: string): T[] {
  try {
    const raw = window.sessionStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeGuest<T>(key: string, list: T[]): void {
  try {
    if (list.length) window.sessionStorage.setItem(key, JSON.stringify(list));
    else window.sessionStorage.removeItem(key);
  } catch {
    // Storage blocked: kept until the page closes.
  }
}

const KitchenContext = createContext<KitchenState | null>(null);

export function useKitchen(): KitchenState {
  const ctx = useContext(KitchenContext);
  if (!ctx) throw new Error('useKitchen must be used inside KitchenProvider');
  return ctx;
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

export function KitchenProvider({ children }: { children: ReactNode }) {
  const { session, beforeSignOut } = useAuth();
  const { status: venueStatus, venue } = useVenue();
  const signedIn = Boolean(session);
  const venueId = venue?.id ?? null;
  const canEdit = useCanEdit();
  // Work from before signing in moves only into a venue of your own, never one you joined.
  const ownVenue = venue?.role === 'owner';

  const [guestIngredients, setGuestIngredients] = useState<Ingredient[]>([]);
  const [guestDishes, setGuestDishes] = useState<Dish[]>([]);
  const [account, setAccount] = useState<{ venueId: string; ingredients: Ingredient[]; dishes: Dish[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const loadedGuest = useRef(false);

  // Guest lists come back after a reload in the same tab.
  useEffect(() => {
    if (loadedGuest.current) return;
    loadedGuest.current = true;
    setGuestIngredients(readGuest<Ingredient>(GUEST_INGREDIENTS));
    setGuestDishes(readGuest<Dish>(GUEST_DISHES));
  }, []);

  // Signed in with a venue open: move any guest work in, then load the venue.
  useEffect(() => {
    const db = getSupabase();
    if (!db || !signedIn || venueStatus !== 'ready' || !venueId) return;
    let cancelled = false;
    (async () => {
      try {
        const movingIngredients = readGuest<Ingredient>(GUEST_INGREDIENTS);
        const movingDishes = readGuest<Dish>(GUEST_DISHES);
        if (ownVenue && (movingIngredients.length || movingDishes.length)) {
          const movedI = await moveGuestIngredients(db, venueId, movingIngredients);
          const movedD = await moveGuestDishes(db, venueId, movingDishes);
          writeGuest(GUEST_INGREDIENTS, []);
          writeGuest(GUEST_DISHES, []);
          if (!cancelled) {
            setGuestIngredients([]);
            setGuestDishes([]);
            if (movedI || movedD) {
              const parts = [movedI ? plural(movedI, 'ingredient', 'ingredients') : '', movedD ? plural(movedD, 'dish', 'dishes') : '']
                .filter(Boolean)
                .join(' and ');
              setNotice(`Saved ${parts} from before you signed in to ${venue?.name ?? 'your venue'}.`);
              // Work carried over from before signing in: keep going in that venue, not The Pass.
              markVenuePicked(true);
              track('guest_items_moved', { ingredients: movedI, dishes: movedD });
            }
          }
        }
        const [ingredients, dishes] = await Promise.all([listIngredients(db, venueId), listDishes(db, venueId)]);
        if (!cancelled) {
          setAccount({ venueId, ingredients, dishes });
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load your kitchen.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [signedIn, venueStatus, venueId, venue?.name, ownVenue]);

  // Signing out: drop the account's lists from the screen straight away.
  useEffect(() => beforeSignOut(async () => setAccount(null)), [beforeSignOut]);

  const mode: KitchenState['mode'] = signedIn ? 'account' : 'guest';
  const current = account && account.venueId === venueId ? account : null;
  const ingredients = useMemo(
    () => (mode === 'guest' ? guestIngredients : current?.ingredients ?? []),
    [mode, guestIngredients, current],
  );
  const dishes = useMemo(() => (mode === 'guest' ? guestDishes : current?.dishes ?? []), [mode, guestDishes, current]);
  const status: KitchenState['status'] =
    mode === 'guest' ? 'ready' : error && !current ? 'error' : current ? 'ready' : 'loading';

  const saveIngredient = useCallback(
    async (input: IngredientInput): Promise<Ingredient> => {
      const problem = validateIngredient(input);
      if (problem) throw new Error(problem);
      const clean = normalizeIngredient(input);
      if (!signedIn) {
        const saved: Ingredient = { ...clean, id: clean.id ?? newId() } as Ingredient;
        setGuestIngredients((list) => {
          const next = list.some((i) => i.id === saved.id) ? list.map((i) => (i.id === saved.id ? saved : i)) : [...list, saved];
          writeGuest(GUEST_INGREDIENTS, next);
          return next;
        });
        track('ingredient_saved', { category: saved.category, is_new: !input.id, signed_in: false });
        return saved;
      }
      if (!canEdit) throw new Error(STAFF_ONLY);
      const db = getSupabase();
      if (!db || !venueId) throw new Error('Your kitchen is still loading. Try again in a moment.');
      const saved = input.id ? await updateIngredient(db, clean as Ingredient) : await insertIngredient(db, venueId, clean);
      setAccount((a) =>
        a && a.venueId === venueId
          ? {
              ...a,
              ingredients: a.ingredients.some((i) => i.id === saved.id)
                ? a.ingredients.map((i) => (i.id === saved.id ? saved : i))
                : [...a.ingredients, saved],
            }
          : a,
      );
      track('ingredient_saved', { category: saved.category, is_new: !input.id, signed_in: true });
      return saved;
    },
    [signedIn, venueId, canEdit],
  );

  const deleteIngredient = useCallback(
    async (id: string) => {
      const category = ingredients.find((i) => i.id === id)?.category ?? 'other';
      if (!signedIn) {
        setGuestIngredients((list) => {
          const next = list.filter((i) => i.id !== id);
          writeGuest(GUEST_INGREDIENTS, next);
          return next;
        });
      } else {
        if (!canEdit) throw new Error(STAFF_ONLY);
        const db = getSupabase();
        if (!db) throw new Error('Accounts are not available right now.');
        await dbDeleteIngredient(db, id);
        setAccount((a) => (a ? { ...a, ingredients: a.ingredients.filter((i) => i.id !== id) } : a));
      }
      track('ingredient_deleted', { category });
    },
    [signedIn, ingredients, canEdit],
  );

  const saveDish = useCallback(
    async (dish: Dish) => {
      const isNew = !dishes.some((d) => d.id === dish.id);
      if (!signedIn) {
        setGuestDishes((list) => {
          const next = isNew ? [...list, dish] : list.map((d) => (d.id === dish.id ? dish : d));
          writeGuest(GUEST_DISHES, next);
          return next;
        });
      } else {
        if (!canEdit) throw new Error(STAFF_ONLY);
        const db = getSupabase();
        if (!db || !venueId) throw new Error('Your kitchen is still loading. Try again in a moment.');
        await dbSaveDish(db, venueId, dish);
        setAccount((a) =>
          a && a.venueId === venueId
            ? { ...a, dishes: isNew ? [...a.dishes, dish] : a.dishes.map((d) => (d.id === dish.id ? dish : d)) }
            : a,
        );
      }
      track('dish_saved', { is_new: isNew, lines: dish.lines.length });
    },
    [signedIn, venueId, dishes, canEdit],
  );

  const deleteDish = useCallback(
    async (id: string) => {
      if (!signedIn) {
        setGuestDishes((list) => {
          const next = list.filter((d) => d.id !== id);
          writeGuest(GUEST_DISHES, next);
          return next;
        });
        return;
      }
      if (!canEdit) throw new Error(STAFF_ONLY);
      const db = getSupabase();
      if (!db) throw new Error('Accounts are not available right now.');
      await dbDeleteDish(db, id);
      setAccount((a) => (a ? { ...a, dishes: a.dishes.filter((d) => d.id !== id) } : a));
    },
    [signedIn, canEdit],
  );

  const ingredientMap = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const costContext = useMemo(() => context(ingredientMap, dishes), [ingredientMap, dishes]);

  const value = useMemo<KitchenState>(
    () => ({
      mode,
      status,
      error,
      ingredients,
      ingredientMap,
      dishes,
      costContext,
      notice,
      dismissNotice: () => setNotice(null),
      saveIngredient,
      deleteIngredient,
      saveDish,
      deleteDish,
      canEdit: mode === 'guest' || canEdit,
    }),
    [mode, status, error, ingredients, ingredientMap, dishes, costContext, notice, saveIngredient, deleteIngredient, saveDish, deleteDish, canEdit],
  );
  return <KitchenContext.Provider value={value}>{children}</KitchenContext.Provider>;
}
