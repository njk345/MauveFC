"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { User } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/client";
import type { Club, PlayerInvitation } from "@/lib/types";
import { mauveClub } from "../club-provider";
import { clubId, configured, liveMode } from "@/lib/supabase/config";
type Auth = {
  user: User | null;
  owner: boolean;
  /** Manages at least one season, so club-wide captain views are available. */
  anyCaptain: boolean;
  /** Can manage this season: owners always, captains only where assigned. */
  captainOf: (seasonId?: string) => boolean;
  /** Can open this season's private matchday tools. */
  teamOf: (seasonId?: string) => boolean;
  /** Changes whenever the account's permissions change. */
  roleKey: string;
  captainSeasonIds: string[];
  ownerInvite: boolean;
  /** Clubs waiting for this person to accept or decline. */
  invitations: PlayerInvitation[];
  clubs: (Club & { owner: boolean })[];
  /** Runs the site: invites clubs and can pause imports. */
  operator: boolean;
  canStartClub: boolean;
  member: boolean;
  playerId: string | null;
  passwordSetup: boolean;
  startPasswordSetup: () => void;
  finishPasswordSetup: () => void;
  refreshAccess: () => Promise<void>;
  loading: boolean;
  error: string;
  live: boolean;
  configured: boolean;
  signOut: () => Promise<void>;
};
const Context = createContext<Auth | null>(null);
type VerifiedAccess = Pick<
  Auth,
  | "owner"
  | "captainSeasonIds"
  | "ownerInvite"
  | "invitations"
  | "clubs"
  | "operator"
  | "canStartClub"
  | "member"
  | "playerId"
> & {
  user: User;
  /** Null when the server does not report seasons; it still checks access. */
  teamSeasonIds: string[] | null;
};

function isTemporaryFailure(status: number) {
  return status === 0 || status === 429 || status >= 500;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<VerifiedAccess | null>(null),
    [passwordSetup, setPasswordSetup] = useState(false),
    [loading, setLoading] = useState(configured),
    [error, setError] = useState("");
  const checkAccess = useRef<(() => Promise<void>) | null>(null);
  const refreshAccess = useCallback(async () => {
    if (!checkAccess.current)
      throw new Error("Team access could not be verified.");
    await checkAccess.current();
  }, []);
  useEffect(() => {
    if (!configured) return;
    const callbackType = new URLSearchParams(window.location.hash.slice(1)).get(
      "type",
    );
    if (
      ["invite", "recovery"].includes(callbackType || "") &&
      !new URLSearchParams(window.location.hash.slice(1)).has("token_hash")
    )
      setPasswordSetup(true);
    const client = getBrowserClient();
    let active = true,
      sequence = 0;
    let verifiedUserId: string | undefined;
    let pendingCheck: ReturnType<typeof setTimeout> | undefined;
    function clearAccess() {
      verifiedUserId = undefined;
      setAccess(null);
    }
    async function check() {
      clearTimeout(pendingCheck);
      const current = ++sequence;
      let temporaryFailure = false;
      try {
        const {
          data: { user },
          error: authError,
        } = await client.auth.getUser();
        if (!active || current !== sequence) return;
        if (authError && authError.name !== "AuthSessionMissingError") {
          temporaryFailure =
            authError.name === "AuthRetryableFetchError" ||
            isTemporaryFailure(authError.status ?? 400);
          throw authError;
        }
        if (!user) {
          clearAccess();
          setError("");
          return;
        }
        if (user.id !== verifiedUserId) {
          clearAccess();
          setLoading(true);
        }
        const {
          data,
          error: accessError,
          status,
        } = await client.rpc("get_team_access", {
          p_club_id: clubId || null,
        });
        if (!active || current !== sequence) return;
        if (accessError) {
          temporaryFailure = isTemporaryFailure(status);
          throw accessError;
        }
        verifiedUserId = user.id;
        setAccess({
          user,
          owner: data?.owner ?? data?.role === "captain",
          captainSeasonIds: data?.captainSeasonIds ?? [],
          teamSeasonIds: data?.teamSeasonIds ?? null,
          ownerInvite: Boolean(data?.ownerInvite),
          invitations: data?.invitations ?? [],
          // Before clubs had addresses there was only Mauve FC.
          clubs:
            data?.clubs ??
            (data?.member || (!clubId && !data?.invitations?.length)
              ? [{ ...mauveClub, owner: data?.role === "captain" }]
              : []),
          operator: Boolean(data?.operator),
          canStartClub: Boolean(data?.canStartClub),
          member: Boolean(data?.member),
          playerId: data?.playerId || null,
        });
        setError("");
      } catch {
        if (!active || current !== sequence) return;
        // Keep the current workspace through a network interruption for the
        // same verified account. The backend still authorizes each request.
        if (!temporaryFailure || !verifiedUserId) {
          clearAccess();
          setError("We could not verify your session. Please sign in again.");
        }
        throw new Error("Team access could not be verified.");
      } finally {
        if (active && current === sequence) setLoading(false);
      }
    }
    checkAccess.current = check;
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      clearTimeout(pendingCheck);
      sequence++;
      if (!session) {
        clearAccess();
        setLoading(false);
        setError("");
        if (event === "SIGNED_OUT") setPasswordSetup(false);
        return;
      }
      if (session.user.id !== verifiedUserId) {
        clearAccess();
        setLoading(true);
      }
      if (event === "PASSWORD_RECOVERY") setPasswordSetup(true);
      // SIGNED_IN also fires when a tab regains focus. Recheck access without
      // returning an already verified user to the initial loading screen.
      pendingCheck = setTimeout(() => {
        if (active) void check().catch(() => {});
      }, 0);
    });
    return () => {
      active = false;
      clearTimeout(pendingCheck);
      checkAccess.current = null;
      subscription.unsubscribe();
    };
  }, []);
  async function signOut() {
    const { error } = await getBrowserClient().auth.signOut();
    if (error) throw new Error("Could not sign out. Please try again.");
  }
  const owner = access?.owner ?? false,
    captainSeasonIds = access?.captainSeasonIds ?? [];
  const captainOf = (seasonId?: string) =>
    owner || (!!seasonId && captainSeasonIds.includes(seasonId));
  const teamOf = (seasonId?: string) =>
    captainOf(seasonId) ||
    (!!access?.member &&
      (!access.teamSeasonIds ||
        (!!seasonId && access.teamSeasonIds.includes(seasonId))));
  return (
    <Context.Provider
      value={{
        user: access?.user ?? null,
        owner,
        anyCaptain: owner || captainSeasonIds.length > 0,
        captainOf,
        teamOf,
        roleKey: owner ? "owner" : [...captainSeasonIds].sort().join(),
        captainSeasonIds,
        ownerInvite: access?.ownerInvite ?? false,
        invitations: access?.invitations ?? [],
        clubs: access?.clubs ?? [],
        operator: access?.operator ?? false,
        canStartClub: access?.canStartClub ?? false,
        member: access?.member ?? false,
        playerId: access?.playerId ?? null,
        passwordSetup,
        startPasswordSetup: () => setPasswordSetup(true),
        finishPasswordSetup: () => setPasswordSetup(false),
        refreshAccess,
        loading,
        error,
        live: liveMode,
        configured,
        signOut,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useAuth() {
  const auth = useContext(Context);
  if (!auth) throw new Error("Auth provider missing");
  return auth;
}
