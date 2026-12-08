import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import usePersistentState from "./usePersistentState";
import type { SyncedPrints, SyncedState } from "../lib/cloud/records";
import { changesToPush } from "../lib/cloud/records";
import { syncRound } from "../lib/cloud/syncRound";
import type { CloudBusiness, CloudInvite, CloudMember } from "../lib/cloud/backend";
import type { Auth } from "./authContext";
import type { Role } from "../types";

/** Which cloud business this device's data belongs to, and what it last agreed with the cloud */
export interface CloudLink {
  businessId: string;
  userId: string;
  synced: SyncedPrints;
  lastPull: string | null;
  /** set when joining an existing business: this device's data is replaced by the cloud's on the next sync */
  replaceLocal?: boolean;
}

export type SyncStatus = "off" | "signedOut" | "notLinked" | "syncing" | "synced" | "offline" | "error";

export interface CloudSync {
  status: SyncStatus;
  lastSyncedAt: Date | null;
  error: string;
  linked: boolean;
  /** The cloud business this device is linked to (null when not linked) */
  businessId: string | null;
  businesses: CloudBusiness[] | null; // businesses the signed-in person belongs to (null while loading)
  members: CloudMember[];
  invites: CloudInvite[];
  syncNow: () => Promise<void>;
  uploadThisDevice: () => Promise<void>;
  /** Uploads as soon as the person's own business is set up (used right after setting one up while signed in) */
  uploadWhenReady: () => void;
  joinBusiness: (businessId: string) => void;
  /** Signed in and the person's business is on its way: show a loading screen, not the demo */
  loading: boolean;
  /** The business being loaded, when known */
  loadingName: string | null;
  disconnect: () => void;
  refreshTeam: () => Promise<void>;
  invite: (invite: CloudInvite) => Promise<void>;
  cancelInvite: (email: string) => Promise<void>;
  setRole: (userId: string, role: Role) => Promise<void>;
  removeMember: (userId: string) => Promise<void>;
}

const DEBOUNCE_MS = 1_500;
/** Longest wait on the loading screen for the first sync after opening; then what's on the device shows */
export const OPENING_MS = 4000;

interface Options {
  auth: Auth;
  snapshot: SyncedState;
  empty: SyncedState; // what an empty business looks like (used before downloading one)
  apply: (state: SyncedState) => void;
  businessName: string;
  canUpload: boolean; // only a business of the person's own (not the demo) can be uploaded
  autoOpen: boolean; // this device only has the demo (or nothing yet), so a cloud business can replace it without asking
  fresh: boolean; // nothing on this device yet (just signed in): wait for the business list on a loading screen
  pollSeconds: number; // how often to check for the team's changes (the business's setting); 0: only on request
  onLinked: () => void;
  /** after a round that sent or received records: which kinds */
  onSynced?: (businessId: string, touched: string[]) => void;
}

/** Keeps this device's data and the cloud in step while someone is signed in. */
export default function useCloudSync({ auth, snapshot, empty, apply, businessName, canUpload, autoOpen, fresh, pollSeconds, onLinked, onSynced }: Options): CloudSync {
  const { backend, user, status: authStatus } = auth;
  const [link, setLink] = usePersistentState<CloudLink | null>("cloud", null);
  const [status, setStatus] = useState<SyncStatus>("off");
  const [error, setError] = useState("");
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [businesses, setBusinesses] = useState<CloudBusiness[] | null>(null);
  const [members, setMembers] = useState<CloudMember[]>([]);
  const [invites, setInvites] = useState<CloudInvite[]>([]);

  const ready = authStatus === "signedIn" && !!backend && !!user;
  const active = ready && !!link && link.userId === user!.id;
  // Just opened: the first round with the cloud is still going. The app waits on the loading screen
  // (for up to OPENING_MS) rather than showing what's on this device and then jumping to the latest.
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (!active || opened) return;
    const t = setTimeout(() => setOpened(true), OPENING_MS);
    return () => clearTimeout(t);
  }, [active, opened]);

  // The latest values, for the sync loop (which outlives renders)
  const snap = useRef(snapshot);
  const linkRef = useRef(link);
  useEffect(() => {
    snap.current = snapshot;
    linkRef.current = link;
  });
  const onSyncedRef = useRef(onSynced);
  useEffect(() => {
    onSyncedRef.current = onSynced;
  });
  const running = useRef(false);
  const again = useRef(false);
  const syncAgain = useRef<() => void>(() => {});

  const refreshTeam = useCallback(async () => {
    const l = linkRef.current;
    if (!backend || !l) return;
    const [m, i] = await Promise.all([backend.members(l.businessId), backend.invites(l.businessId).catch(() => [])]);
    setMembers(m);
    setInvites(i);
  }, [backend]);

  const syncNow = useCallback(async () => {
    const l = linkRef.current;
    if (!backend || !l) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    setStatus("syncing");
    try {
      const round = await syncRound(backend, l, () => snap.current, empty);
      if (round.state) {
        apply(round.state);
        snap.current = round.state;
      }
      const next: CloudLink = { ...l, ...round.link };
      linkRef.current = next;
      setLink(next);
      setLastSyncedAt(new Date());
      setError("");
      setStatus("synced");
      if (round.touched.length) onSyncedRef.current?.(l.businessId, round.touched);
    } catch (err) {
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      setStatus(offline ? "offline" : "error");
      setError(offline ? "" : err instanceof Error ? err.message : "Sync failed.");
    } finally {
      running.current = false;
      setOpened(true);
      if (again.current) {
        again.current = false;
        setTimeout(() => syncAgain.current(), 0);
      }
    }
  }, [backend, apply, empty, setLink]);
  useEffect(() => {
    syncAgain.current = () => void syncNow();
  }, [syncNow]);

  // Signed in: join any invites, then load the businesses this person belongs to
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      try {
        await backend!.acceptInvites();
        const list = await backend!.myBusinesses();
        if (!cancelled) setBusinesses(list);
      } catch (err) {
        if (!cancelled) {
          setStatus("error");
          setError(err instanceof Error ? err.message : "Couldn't load your businesses.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, backend, auth.enabled, user?.id]);

  // The latest sync functions, so the timers below aren't restarted (and don't sync again) on every render
  const syncRef = useRef(syncNow);
  const teamRef = useRef(refreshTeam);
  useEffect(() => {
    syncRef.current = syncNow;
    teamRef.current = refreshTeam;
  });

  // Linked: sync now, then on the business's schedule (30 seconds to 5 minutes) while the app is on
  // screen, when the connection comes back and when the app is reopened
  useEffect(() => {
    if (!active) return;
    const first = setTimeout(() => {
      void syncRef.current();
      void teamRef.current();
    }, 0);
    // manual (0): no timer, only when the app is opened or reconnects, or on Sync now
    const timer = pollSeconds > 0 ? setInterval(() => document.visibilityState !== "hidden" && void syncRef.current(), pollSeconds * 1000) : undefined;
    const onBack = () => void syncRef.current();
    const onVisible = () => document.visibilityState === "visible" && void syncRef.current();
    window.addEventListener("online", onBack);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("online", onBack);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, link?.businessId, pollSeconds]);

  // A change on this device: send it shortly after (several quick changes go together). Data that just
  // arrived from the cloud also changes the snapshot, but there's nothing to send then, so no request.
  useEffect(() => {
    const l = linkRef.current;
    if (!active || !l || l.replaceLocal || !changesToPush(snapshot, l.synced).length) return;
    const timer = setTimeout(() => void syncRef.current(), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [snapshot, active]);

  const [uploadPending, setUploadPending] = useState(false);
  const uploadThisDevice = useCallback(async () => {
    if (!backend || !user) return;
    if (!canUpload) throw new Error("Set up your own business first; the demo bakery can't be uploaded.");
    const businessId = await backend.createBusiness(businessName, user.name);
    const next: CloudLink = { businessId, userId: user.id, synced: {}, lastPull: null };
    linkRef.current = next;
    setLink(next);
    setBusinesses((list) => [...(list ?? []), { id: businessId, name: businessName, role: "Owner" }]);
    onLinked();
  }, [backend, user, canUpload, businessName, setLink, onLinked]);

  // Set up while signed in: upload once the new business exists on this device
  useEffect(() => {
    if (!uploadPending || !ready || !canUpload || link) return;
    const t = setTimeout(() => {
      setUploadPending(false);
      uploadThisDevice().catch((err: Error) => setError(err.message));
    }, 0);
    return () => clearTimeout(t);
  }, [uploadPending, ready, canUpload, link, uploadThisDevice]);

  const joinBusiness = useCallback(
    (businessId: string) => {
      if (!user) return;
      const next: CloudLink = { businessId, userId: user.id, synced: {}, lastPull: null, replaceLocal: true };
      linkRef.current = next;
      setLink(next);
      onLinked();
    },
    [user, setLink, onLinked]
  );

  // Signed in on a device that only has the demo: open the person's business straight away
  const onlyBusiness = ready && !link && autoOpen && businesses?.length === 1 ? businesses[0].id : null;
  useEffect(() => {
    if (!onlyBusiness) return;
    const t = setTimeout(() => joinBusiness(onlyBusiness), 0);
    return () => clearTimeout(t);
  }, [onlyBusiness, joinBusiness]);

  // Signed in and the person's business is on its way (being chosen or downloaded): the app shows a
  // loading screen instead of the demo or what was on the device before
  const joining = active && !!link?.replaceLocal;
  const waitingForList = ready && !link && fresh && businesses === null && !error;
  const opening = active && !opened && !link?.replaceLocal && typeof navigator !== "undefined" && navigator.onLine !== false;
  const loading = joining || waitingForList || !!onlyBusiness || opening;
  const loadingId = link?.businessId ?? onlyBusiness;
  const loadingName = (loading && businesses?.find((b) => b.id === loadingId)?.name) || null;

  const disconnect = useCallback(() => {
    linkRef.current = null;
    setLink(null);
    setMembers([]);
    setInvites([]);
  }, [setLink]);

  const teamAction = useCallback(
    <A extends unknown[]>(fn: (businessId: string, ...args: A) => Promise<void>) =>
      async (...args: A) => {
        const l = linkRef.current;
        if (!l) return;
        await fn(l.businessId, ...args);
        await refreshTeam();
      },
    [refreshTeam]
  );

  const linkedId = link?.businessId;
  return useMemo(
    (): CloudSync => ({
      status: active ? status : ready ? "notLinked" : auth.enabled ? "signedOut" : "off",
      lastSyncedAt,
      error,
      linked: active,
      businessId: active ? (linkedId ?? null) : null,
      businesses: ready ? businesses : null,
      members,
      invites,
      syncNow,
      uploadThisDevice,
      uploadWhenReady: () => setUploadPending(true),
      joinBusiness,
      loading,
      loadingName,
      disconnect,
      refreshTeam,
      invite: teamAction((b, i: CloudInvite) => backend!.invite(b, i)),
      cancelInvite: teamAction((b, email: string) => backend!.cancelInvite(b, email)),
      setRole: teamAction((b, userId: string, role: Role) => backend!.setRole(b, userId, role)),
      removeMember: teamAction((b, userId: string) => backend!.removeMember(b, userId)),
    }),
    [active, linkedId, status, ready, auth.enabled, lastSyncedAt, error, businesses, members, invites, syncNow, uploadThisDevice, joinBusiness, loading, loadingName, disconnect, refreshTeam, teamAction, backend]
  );
}
