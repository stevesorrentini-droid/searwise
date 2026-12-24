import type { KeyboardEvent } from 'react';

/**
 * Counting fast: Enter in a count box goes to the same box on the next line, like going down a
 * column in a spreadsheet (full, then the next full). On the last line it leaves the box, which
 * saves. Boxes opt in with data-enter-next="<column>"; put this on the sheet's onKeyDown.
 */
export function enterToNext(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
  const box = e.target;
  if (!(box instanceof HTMLInputElement)) return;
  const column = box.dataset.enterNext;
  if (!column) return;
  e.preventDefault();
  const boxes = Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>('input[data-enter-next]')).filter((b) => b.dataset.enterNext === column && !b.disabled);
  const next = boxes[boxes.indexOf(box) + 1];
  if (next) {
    next.focus();
    next.select();
  } else {
    box.blur();
  }
}
