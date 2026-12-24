'use client';

import { useState } from 'react';
import { track } from '@/lib/analytics';
import { orderMailto } from '@/lib/order-message';

/**
 * Send the order list to a rep: Copy (to paste into a text), Share (a phone's share sheet, when there
 * is one) and Email (opens the mail app with the order filled in). (Ported from Shakewise.)
 */
export default function OrderSend({ message, venue, items }: { message: string; venue?: string; items: number }) {
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied('done');
      track('order_sent', { how: 'copy', items });
      setTimeout(() => setCopied('idle'), 2500);
    } catch {
      setCopied('failed');
    }
  }

  async function share() {
    try {
      await navigator.share({ title: venue ? `Order for ${venue}` : 'Order', text: message });
      track('order_sent', { how: 'share', items });
    } catch {
      // Closing the share sheet isn't an error worth showing.
    }
  }

  const button = 'min-h-10 rounded-md border border-line px-3 text-sm text-cream hover:border-current';
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="order-send">
      <button type="button" onClick={() => void copy()} className={button} data-testid="order-copy">
        {copied === 'done' ? 'Copied' : 'Copy order'}
      </button>
      {canShare && (
        <button type="button" onClick={() => void share()} className={button} data-testid="order-share">
          Share
        </button>
      )}
      <a href={orderMailto(message, venue)} onClick={() => track('order_sent', { how: 'email', items })} className={`${button} inline-flex items-center`} data-testid="order-email">
        Email
      </a>
      {copied === 'failed' && (
        <span className="text-xs text-muted" role="alert" data-testid="order-copy-failed">
          Couldn&apos;t copy here. Use Email or Share instead.
        </span>
      )}
    </div>
  );
}
