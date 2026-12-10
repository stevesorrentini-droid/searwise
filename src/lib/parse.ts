/** What a person typed ("$12", "8.50", " 62% ") as a number, or null if blank or not a number. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[$,%\s]/g, '');
  if (cleaned === '') return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}
