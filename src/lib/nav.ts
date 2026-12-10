/**
 * "Upload inventory" buttons live on more than one tab. Pressing one opens the Inventory tab with
 * the upload open, through one window event, so the tabs don't need to know about each other.
 */
const OPEN_IMPORT = 'searwise:open-inventory-import';

export function openInventoryImport(): void {
  window.dispatchEvent(new Event(OPEN_IMPORT));
}

export function onOpenInventoryImport(handler: () => void): () => void {
  window.addEventListener(OPEN_IMPORT, handler);
  return () => window.removeEventListener(OPEN_IMPORT, handler);
}
