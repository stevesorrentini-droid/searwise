'use client';

import { useCallback, useEffect, useState } from 'react';
import { track } from '@/lib/analytics';
import { getSupabase } from '@/lib/supabase';
import {
  canRemove,
  createInvite,
  deleteInvite,
  inviteLife,
  invitableRoles,
  inviteUrl,
  listInvites,
  listTeam,
  removeMember,
  ROLE_HELP,
  ROLE_LABELS,
  setMemberRole,
  type Invite,
  type InviteRole,
  type TeamMember,
} from '@/lib/team';
import type { Venue } from '@/lib/venues';
import { useAuth } from './AuthProvider';

/**
 * A venue's team, on The Pass: everyone in it with their role, and for the owner and Managers,
 * invite links to share. The owner changes roles; anyone can leave a venue they joined.
 */
export default function VenueTeam({ venue, onLeft }: { venue: Venue; onLeft: () => void }) {
  const { session } = useAuth();
  const me = session?.user.id ?? null;
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const roles = invitableRoles(venue.role);
  const [newRole, setNewRole] = useState<InviteRole>(roles.includes('staff') ? 'staff' : 'manager');

  const load = useCallback(async () => {
    const db = getSupabase();
    if (!db) return;
    try {
      const [t, i] = await Promise.all([listTeam(db, venue.id), roles.length ? listInvites(db, venue.id) : Promise.resolve([])]);
      setTeam(t);
      setInvites(i);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the team.');
    }
    // roles follow venue.role
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venue.id, venue.role]);

  useEffect(() => {
    // Loads when the panel opens (and again after each change, through load()).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await task();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function copy(token: string) {
    const url = inviteUrl(window.location.origin, token);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(token);
    } catch {
      // No clipboard (an older browser or an in-app one): the link is shown to copy by hand.
      setCopied(null);
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3 text-sm" data-testid="venue-team">
      <p className="text-[11px] uppercase tracking-[0.18em] text-muted">Team</p>
      {error && (
        <p className="text-sm text-bad" role="alert" data-testid="team-error">
          {error}
        </p>
      )}
      {!team && !error && <p className="text-xs text-muted">Loading the team…</p>}
      {team && (
        <ul className="flex flex-col gap-2" data-testid="team-list">
          {team.map((m) => (
            <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-2" data-testid="team-member">
              <span className="min-w-0 truncate text-cream" data-testid="team-member-email">
                {m.email || 'Someone'}
                {m.user_id === me && <span className="text-muted"> (you)</span>}
              </span>
              <span className="flex items-center gap-2">
                {venue.role === 'owner' && m.role !== 'owner' ? (
                  <select
                    className="rounded-md border border-line bg-ink px-2 py-1 text-xs text-cream"
                    value={m.role}
                    disabled={busy}
                    onChange={(e) => {
                      const role = e.target.value as InviteRole;
                      track('team_role_changed', { role });
                      void run(() => setMemberRole(getSupabase()!, venue.id, m.user_id, role));
                    }}
                    aria-label={`Role for ${m.email}`}
                    data-testid="team-member-role-select"
                  >
                    <option value="manager">Manager</option>
                    <option value="staff">Staff</option>
                  </select>
                ) : (
                  <span className="text-xs text-muted" data-testid="team-member-role">
                    {ROLE_LABELS[m.role]}
                  </span>
                )}
                {m.user_id !== me && canRemove(venue.role, m, me) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      track('team_member_removed', { self: false });
                      void run(() => removeMember(getSupabase()!, venue.id, m.user_id));
                    }}
                    className="text-xs text-muted hover:text-bad"
                    data-testid="team-member-remove"
                  >
                    Remove
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {roles.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {roles.length > 1 ? (
              <select
                className="rounded-md border border-line bg-ink px-2 py-1.5 text-sm text-cream"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as InviteRole)}
                aria-label="Role for the new link"
                data-testid="invite-role"
              >
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs text-muted">Staff</span>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const role = roles.length > 1 ? newRole : roles[0];
                  const invite = await createInvite(getSupabase()!, venue.id, role);
                  track('team_invite_created', { role });
                  await copy(invite.token);
                })
              }
              className="rounded-md border border-copper px-3 py-1.5 text-sm text-copper hover:bg-copper/10 disabled:opacity-50"
              data-testid="invite-create"
            >
              Make an invite link
            </button>
          </div>
          <p className="text-xs text-muted">{ROLE_HELP[roles.length > 1 ? newRole : roles[0]]} Anyone with the link can join for 7 days.</p>
          {invites.length > 0 && (
            <ul className="flex flex-col gap-2" data-testid="invite-list">
              {invites.map((i) => (
                <li key={i.token} className="flex flex-col gap-1 rounded-md border border-line p-2" data-testid="invite-item">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-cream">
                      {ROLE_LABELS[i.role]} link · <span className="text-muted">{inviteLife(i.expires_at)}</span>
                    </span>
                    <span className="flex gap-3">
                      <button type="button" onClick={() => void copy(i.token)} className="text-xs text-copper hover:underline" data-testid="invite-copy">
                        {copied === i.token ? 'Copied' : 'Copy link'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void run(() => deleteInvite(getSupabase()!, i.token))}
                        className="text-xs text-muted hover:text-bad"
                        data-testid="invite-delete"
                      >
                        Turn off
                      </button>
                    </span>
                  </div>
                  <input
                    readOnly
                    value={inviteUrl(typeof window === 'undefined' ? '' : window.location.origin, i.token)}
                    onFocus={(e) => e.currentTarget.select()}
                    className="w-full rounded bg-ink px-2 py-1 font-mono text-[11px] text-muted"
                    aria-label={`${ROLE_LABELS[i.role]} invite link`}
                    data-testid="invite-url"
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {venue.role !== 'owner' && me && (
        <div className="pt-1">
          {confirmLeave ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-bad">Leave {venue.name}? You&apos;ll need a new link to come back.</span>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  // Not through run(): once you've left, the team can't be loaded again.
                  setBusy(true);
                  setError(null);
                  try {
                    await removeMember(getSupabase()!, venue.id, me);
                    track('team_member_removed', { self: true });
                    onLeft();
                  } catch (e) {
                    setError(e instanceof Error ? e.message : 'Could not leave just now. Try again.');
                    setBusy(false);
                  }
                }}
                className="rounded-md bg-bad px-3 py-1 text-xs font-medium text-ink"
                data-testid="team-leave-confirm"
              >
                Leave
              </button>
              <button type="button" onClick={() => setConfirmLeave(false)} className="text-xs text-muted hover:text-cream">
                Stay
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmLeave(true)} className="text-xs text-muted hover:text-bad" data-testid="team-leave">
              Leave this venue
            </button>
          )}
        </div>
      )}
    </div>
  );
}
