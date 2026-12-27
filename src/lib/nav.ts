/**
 * Buttons on one tab that open another ("Upload inventory" on Ingredients, "Open the food matrix"
 * on Plate cost) send a window event, so the tabs don't need to know about each other.
 */
const OPEN_TAB = 'searwise:open-tab';
const OPEN_IMPORT = 'searwise:open-inventory-import';

export type TabId = 'plate' | 'ingredients' | 'menu' | 'matrix' | 'inventory' | 'yield' | 'mise' | 'temps';

export function openTab(tab: TabId): void {
  window.dispatchEvent(new CustomEvent<TabId>(OPEN_TAB, { detail: tab }));
}

export function onOpenTab(handler: (tab: TabId) => void): () => void {
  const listener = (e: Event) => handler((e as CustomEvent<TabId>).detail);
  window.addEventListener(OPEN_TAB, listener);
  return () => window.removeEventListener(OPEN_TAB, listener);
}

export function openInventoryImport(): void {
  openTab('inventory');
  window.dispatchEvent(new Event(OPEN_IMPORT));
}

export function onOpenInventoryImport(handler: () => void): () => void {
  window.addEventListener(OPEN_IMPORT, handler);
  return () => window.removeEventListener(OPEN_IMPORT, handler);
}
