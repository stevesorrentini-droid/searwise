/**
 * Team access (Shakewise's 019_team_access.sql, and Searwise's 008_team_access.sql for the kitchen):
 * a venue's owner or a Manager shares an invite link; whoever opens it and signs in joins the venue
 * as a Manager or Staff, in both apps (the team is the venue's). The database rules decide
 * what each role can change; this file holds the links, the team list and the helpers around them.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { VenueRole } from './venues';

export type InviteRole = Exclude<VenueRole, 'owner'>;

export interface TeamMember {
  user_id: string;
  email: string;
  role: VenueRole;
  joined_at: string;
}

export interface Invite {
  token: string;
  role: InviteRole;
  created_at: string;
  expires_at: string;
}

export const ROLE_LABELS: Record<VenueRole, string> = { owner: 'Owner', manager: 'Manager', staff: 'Staff' };

/** What each role can do, in a line, for the invite picker and the team list. */
export const ROLE_HELP: Record<VenueRole, string> = {
  owner: 'Everything, plus billing, roles and deleting the venue.',
  manager: 'Changes ingredients, prices and dishes, counts inventory, and invites Staff.',
  staff: 'Sees ingredients, prices and dishes, and counts inventory. Changes nothing else.',
};

/** Which roles you can invite: an owner either, a Manager only Staff, Staff nobody. */
export function invitableRoles(mine: VenueRole | null | undefined): InviteRole[] {
  if (mine === 'owner') return ['manager', 'staff'];
  if (mine === 'manager') return ['staff'];
  return [];
}

/** Can you remove this person? The owner removes anyone, a Manager removes Staff, anyone leaves. */
export function canRemove(mine: VenueRole | null | undefined, them: TeamMember, myUserId: string | null): boolean {
  if (them.role === 'owner') return false;
  if (them.user_id === myUserId) return true;
  return mine === 'owner' || (mine === 'manager' && them.role === 'staff');
}

/** A link token as it comes in: letters and digits only. */
export function normalizeInviteToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const token = raw.trim();
  return /^[A-Za-z0-9]{6,64}$/.test(token) ? token : null;
}

export function inviteUrl(origin: string, token: string): string {
  return `${origin.replace(/\/$/, '')}/?join=${encodeURIComponent(token)}`;
}

/** "Works for 6 more days", "Works for 3 more hours", "Expired". */
export function inviteLife(expiresAt: string, now = Date.now()): string {
  const ms = Date.parse(expiresAt) - now;
  if (!(ms > 0)) return 'Expired';
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 24) return hours <= 1 ? 'Works for about an hour more' : `Works for ${hours} more hours`;
  const days = Math.floor(hours / 24);
  return `Works for ${days} more day${days === 1 ? '' : 's'}`;
}

// ---------- A link waiting for sign-in ----------

/** A link (?join=…) waits here until the person has signed in. */
export const PENDING_INVITE_KEY = 'searwise:join';
const PENDING_EVENT = 'searwise:join-pending';

export function readPendingInvite(): string | null {
  try {
    return normalizeInviteToken(window.localStorage.getItem(PENDING_INVITE_KEY));
  } catch {
    return null;
  }
}

export function setPendingInvite(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(PENDING_INVITE_KEY, token);
    else window.localStorage.removeItem(PENDING_INVITE_KEY);
  } catch {
    // Storage blocked: the link still works while this page stays open.
  }
  window.dispatchEvent(new Event(PENDING_EVENT));
}

export function subscribePendingInvite(onChange: () => void): () => void {
  window.addEventListener(PENDING_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(PENDING_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** Takes ?join=… from the address bar into storage, and tidies the address. Returns the token. */
export function takeInviteFromUrl(): string | null {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('join')) return null;
  const token = normalizeInviteToken(url.searchParams.get('join'));
  url.searchParams.delete('join');
  window.history.replaceState(null, '', url);
  if (token) setPendingInvite(token);
  return token;
}

// ---------- The database ----------

/** Turns the database's words into something to show; its own messages are already plain. */
function message(error: { message?: string } | null, fallback: string): string {
  const text = error?.message ?? '';
  if (/could not find the function|does not exist/i.test(text)) return 'Teams are being switched on. Try again in a few minutes.';
  if (/row-level security|permission denied/i.test(text)) return "You can't do that in this venue.";
  return text || fallback;
}

export async function previewInvite(db: SupabaseClient, token: string): Promise<{ venueName: string; role: InviteRole; expired: boolean } | null> {
  const { data, error } = await db.rpc('invite_preview', { t: token });
  if (error) throw new Error(message(error, 'Could not read the invite.'));
  const row = (data as { venue_name: string; role: InviteRole; expired: boolean }[] | null)?.[0];
  return row ? { venueName: row.venue_name, role: row.role, expired: row.expired } : null;
}

export async function acceptInvite(db: SupabaseClient, token: string): Promise<{ venueId: string; venueName: string; role: VenueRole }> {
  const { data, error } = await db.rpc('accept_venue_invite', { t: token });
  if (error) throw new Error(message(error, 'Could not join just now. Try again.'));
  const row = (data as { venue_id: string; venue_name: string; role: VenueRole }[] | null)?.[0];
  if (!row) throw new Error("This invite link isn't valid. Ask for a new one.");
  return { venueId: row.venue_id, venueName: row.venue_name, role: row.role };
}

export async function listTeam(db: SupabaseClient, venueId: string): Promise<TeamMember[]> {
  const { data, error } = await db.rpc('venue_team', { v: venueId });
  if (error) throw new Error(message(error, 'Could not load the team.'));
  return (data ?? []) as TeamMember[];
}

export async function listInvites(db: SupabaseClient, venueId: string): Promise<Invite[]> {
  const { data, error } = await db
    .from('venue_invites')
    .select('token, role, created_at, expires_at')
    .eq('venue_id', venueId)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });
  if (error) throw new Error(message(error, 'Could not load the invite links.'));
  return (data ?? []) as Invite[];
}

export async function createInvite(db: SupabaseClient, venueId: string, role: InviteRole): Promise<Invite> {
  const { data, error } = await db.from('venue_invites').insert({ venue_id: venueId, role }).select('token, role, created_at, expires_at').single();
  if (error) throw new Error(message(error, 'Could not make the link. Try again.'));
  return data as Invite;
}

export async function deleteInvite(db: SupabaseClient, token: string): Promise<void> {
  const { error } = await db.from('venue_invites').delete().eq('token', token);
  if (error) throw new Error(message(error, 'Could not turn off the link. Try again.'));
}

export async function setMemberRole(db: SupabaseClient, venueId: string, userId: string, role: InviteRole): Promise<void> {
  const { data, error } = await db.from('venue_members').update({ role }).eq('venue_id', venueId).eq('user_id', userId).select('user_id');
  if (error) throw new Error(message(error, 'Could not change the role. Try again.'));
  if (!data?.length) throw new Error("Only the venue's owner can change roles.");
}

/** Removes someone from a venue, or, with your own id, leaves it. */
export async function removeMember(db: SupabaseClient, venueId: string, userId: string): Promise<void> {
  const { data, error } = await db.from('venue_members').delete().eq('venue_id', venueId).eq('user_id', userId).select('user_id');
  if (error) throw new Error(message(error, 'Could not remove them. Try again.'));
  if (!data?.length) throw new Error("You can't remove them from this venue.");
}

/** A shared venue's Searwise plan, for people who can't read its owner's subscription: 'pro' or 'free'. */
export async function sharedVenuePlan(db: SupabaseClient, venueId: string): Promise<'pro' | 'free' | null> {
  const { data, error } = await db.rpc('searwise_venue_plan', { v: venueId });
  if (error) throw new Error(error.message);
  return data === 'pro' || data === 'free' ? data : null;
}
