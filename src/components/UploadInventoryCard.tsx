'use client';

import { openInventoryImport } from '@/lib/nav';
import { useAuth } from './AuthProvider';

/** An upload-tray icon, drawn with the text color. */
export function UploadIcon({ className = 'size-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 15V4" />
      <path d="m7 9 5-5 5 5" />
      <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </svg>
  );
}

/** "Upload an inventory": on the Ingredients tab, so a chef with last month's sheet finds it straight away. */
export default function UploadInventoryCard() {
  const { session, enabled, openSignIn } = useAuth();
  return (
    <section
      aria-label="Upload an inventory"
      className="flex flex-col gap-3 rounded-xl border border-copper/40 bg-copper/5 p-5 sm:flex-row sm:items-center sm:justify-between"
      data-testid="upload-card"
    >
      <div>
        <h2 className="font-serif text-2xl text-cream">Upload an inventory</h2>
        <p className="text-sm text-muted">Last month&apos;s count in Excel, Google Sheets or a PDF fills your price list and starts your count history.</p>
      </div>
      <button
        type="button"
        onClick={() => (session ? openInventoryImport() : enabled && openSignIn('inventory'))}
        className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md bg-copper px-4 text-sm font-medium text-ink"
        data-testid="upload-card-open"
      >
        <UploadIcon />
        {session ? 'Upload inventory' : 'Sign in to upload'}
      </button>
    </section>
  );
}
