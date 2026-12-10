"use client";

import { useState } from "react";
import { track } from "@/lib/analytics";
import { openSister, SISTER } from "@/lib/app-switch";
import { markVenuePicked } from "@/lib/venues";
import { useAuth } from "./AuthProvider";
import { useVenue } from "./VenueProvider";
import SignInForm from "./SignInForm";
import { PlanBadge } from "./Upgrade";
import { inputClass } from "./ui";

/**
 * "Shakewise ↗": opens the bar app. Signed in, it asks the server for a one-time pass so you land
 * there signed in, on the same venue; if that fails, Shakewise opens anyway and asks you to sign in.
 */
function SwitchApp() {
  const { session } = useAuth();
  const { venue } = useVenue();
  const [busy, setBusy] = useState(false);
  const className =
    "min-h-11 inline-flex items-center rounded-md px-3 text-muted underline hover:text-cream";
  const label = `${SISTER.name} ↗`;
  const title = `Open ${SISTER.name}, the bar costing app${session ? ", signed in" : ""}`;

  if (!session) {
    return (
      <a
        href={SISTER.url}
        className={className}
        title={title}
        onClick={() => track("app_switch_started", { signed_in: false, from: "header" })}
        data-testid="app-switch"
      >
        {label}
      </a>
    );
  }

  async function go() {
    setBusy(true);
    track("app_switch_started", { signed_in: true, from: "header" });
    await openSister(session!.access_token, venue?.id ?? null);
  }

  return (
    <button
      type="button"
      onClick={() => void go()}
      disabled={busy}
      className={className + " disabled:opacity-60"}
      title={title}
      data-testid="app-switch"
    >
      {busy ? `Opening ${SISTER.name}…` : label}
    </button>
  );
}

/**
 * Top-right account area. Signed out: "Sign in to save". Signed in: which venue is open (shared
 * with Shakewise), adding a venue, and signing out. Hidden when accounts aren't configured.
 */
export default function AccountBar() {
  const {
    enabled,
    session,
    email,
    signOut,
    signInOpen,
    openSignIn,
    linkError,
    linkSignedIn,
    dismissLinkSignedIn,
  } = useAuth();
  const { status, venues, venue, open, add } = useVenue();
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [venueError, setVenueError] = useState("");

  if (!enabled) return null;

  if (!session) {
    return (
      <div
        className="flex flex-col items-start gap-3 sm:items-end"
        data-testid="account-bar"
      >
        {!signInOpen && !linkError ? (
          <div className="flex flex-wrap items-center gap-2">
            <SwitchApp />
            <button
              type="button"
              onClick={() => openSignIn("header")}
              className="min-h-11 rounded-md border border-copper/60 px-4 text-sm text-copper hover:bg-copper/10"
              data-testid="sign-in-open"
            >
              Sign in to save
            </button>
          </div>
        ) : (
          <SignInForm
            from="header"
            autoFocus={signInOpen}
            intro="Save your ingredients and dishes. We'll email you a link and a code."
          />
        )}
      </div>
    );
  }

  async function addVenue() {
    setVenueError("");
    try {
      await add(newName);
      setAdding(false);
      setNewName("");
    } catch (e) {
      setVenueError(
        e instanceof Error ? e.message : "Could not add the venue.",
      );
    }
  }

  return (
    <div
      className="flex flex-col items-start gap-2 text-sm sm:items-end"
      data-testid="account-bar"
    >
      {linkSignedIn && (
        <p className="text-good" role="status" data-testid="link-signed-in">
          You&apos;re signed in.{" "}
          <button
            type="button"
            className="underline"
            onClick={dismissLinkSignedIn}
          >
            OK
          </button>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {status === "ready" && venues.length > 0 && (
          <label className="flex items-center gap-2">
            <span className="text-muted">Venue</span>
            <select
              className={inputClass + " w-auto min-w-40"}
              value={venue?.id ?? ""}
              onChange={(e) =>
                e.target.value === "__add"
                  ? setAdding(true)
                  : open(e.target.value)
              }
              data-testid="venue-select"
            >
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
              <option value="__add">+ Add a venue…</option>
            </select>
          </label>
        )}
        {status === "ready" && venues.length > 1 && (
          <button
            type="button"
            onClick={() => markVenuePicked(false)}
            className="min-h-11 rounded-md px-3 text-copper underline hover:text-cream"
            data-testid="open-the-pass"
          >
            All venues
          </button>
        )}
        {status === "loading" && (
          <span className="text-muted">Loading your venues…</span>
        )}
        {status === "error" && (
          <span className="text-bad">Couldn&apos;t load your venues.</span>
        )}
        <SwitchApp />
        <span className="text-muted" data-testid="signed-in-email">
          {email}
        </span>
        <button
          type="button"
          onClick={() => void signOut()}
          className="min-h-11 rounded-md px-3 text-muted underline hover:text-cream"
          data-testid="sign-out"
        >
          Sign out
        </button>
      </div>
      <PlanBadge />
      {adding && (
        <div
          className="flex flex-wrap items-center gap-2"
          data-testid="venue-add"
        >
          <input
            className={inputClass + " w-56"}
            placeholder="e.g. Downtown kitchen"
            value={newName}
            autoFocus
            onChange={(e) => setNewName(e.target.value)}
            data-testid="venue-add-name"
          />
          <button
            type="button"
            onClick={() => void addVenue()}
            className="min-h-11 rounded-md bg-copper px-4 text-ink"
            data-testid="venue-add-save"
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => setAdding(false)}
            className="min-h-11 px-2 text-muted underline"
          >
            Cancel
          </button>
          {venueError && <span className="text-bad">{venueError}</span>}
          <span className="basis-full text-xs text-muted">
            New venues show up in Shakewise too.
          </span>
        </div>
      )}
    </div>
  );
}
