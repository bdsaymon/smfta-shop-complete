import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { setDbAuthToken, supabase, type Session, type User } from "@/lib/db";

export type AppRole = "admin" | "moderator" | "viewer";

type Profile = {
  id: string;
  name: string | null;
  full_name?: string | null;
  email: string | null;
  avatar_url: string | null;
  balance?: number | null;
};

export type AdminBearerSession = {
  token: string;
  email: string;
  id: string;
  name: string;
  expiresAt: number;
};

type AuthCtx = {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  roles: AppRole[];
  loading: boolean;
  loadError: string | null;
  isAdmin: boolean;
  isStaff: boolean;
  isSuperAdmin: boolean;
  setAdminBearerSession: (adm: AdminBearerSession | null) => void;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const APPROVED_ADMIN_EMAILS = new Set(["bdsaymon2645@gmail.com", "msftashop@gmail.com"]);
const ADMIN_BEARER_STORAGE_KEY = "smfta_admin_bearer_v1";

function readStoredAdminBearer(): AdminBearerSession | null {
  if (typeof window === "undefined") return null;
  try {
    if (window.sessionStorage.getItem("smfta_admin_logged_out") === "1") return null;
    const raw = window.localStorage.getItem(ADMIN_BEARER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AdminBearerSession>;
    if (
      parsed &&
      typeof parsed.token === "string" &&
      typeof parsed.email === "string" &&
      typeof parsed.id === "string" &&
      typeof parsed.expiresAt === "number" &&
      parsed.expiresAt > Date.now()
    ) {
      return {
        token: parsed.token,
        email: parsed.email,
        id: parsed.id,
        name: typeof parsed.name === "string" ? parsed.name : "Saymon Admin",
        expiresAt: parsed.expiresAt,
      };
    }
    window.localStorage.removeItem(ADMIN_BEARER_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  return null;
}

export function isApprovedAdminEmailClient(email: string | null | undefined): boolean {
  return Boolean(email && APPROVED_ADMIN_EMAILS.has(email.trim().toLowerCase()));
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [adminBearer, setAdminBearer] = useState<AdminBearerSession | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [isAdminFlag, setIsAdminFlag] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadUserData = async (uid: string, userEmail?: string | null) => {
    try {
      setLoadError(null);
      const [{ data: p }, { data: r }, { data: adminAccess }] = await Promise.all([
        supabase
          .from("profiles")
          .select("id,name,full_name,email,avatar_url,balance")
          .eq("id", uid)
          .maybeSingle(),
        supabase.from("user_roles").select("role").eq("user_id", uid),
        (supabase as any).from("admin_access").select("user_id").eq("user_id", uid).maybeSingle(),
      ]);
      const roleList = ((r ?? []) as { role: AppRole }[]).map((x) => x.role);
      const emailMatch = isApprovedAdminEmailClient(userEmail ?? p?.email);
      const approvedAdmin = Boolean(adminAccess) || roleList.includes("admin") || emailMatch;
      setProfile(
        p ??
          (userEmail
            ? {
                id: uid,
                name: emailMatch ? "Saymon Admin" : userEmail.split("@")[0] ?? "User",
                email: userEmail,
                avatar_url: null,
              }
            : null),
      );
      setRoles(approvedAdmin && !roleList.includes("admin") ? ["admin", ...roleList] : roleList);
      setIsAdminFlag(approvedAdmin);
    } catch (e) {
      console.error("[auth] loadUserData failed", e);
      const emailMatch = isApprovedAdminEmailClient(userEmail);
      setProfile(null);
      setRoles(emailMatch ? ["admin"] : []);
      setIsAdminFlag(emailMatch);
      if (!emailMatch) {
        setLoadError(
          "প্রোফাইল লোড করা যায়নি — সংযোগে সমস্যা হয়েছে। পেজটি রিফ্রেশ করে আবার চেষ্টা করুন।",
        );
      }
    }
  };

  useEffect(() => {
    let mounted = true;
    let currentUid: string | null = null;

    const storedAdmin = readStoredAdminBearer();
    if (storedAdmin) {
      setDbAuthToken(storedAdmin.token);
      setAdminBearer(storedAdmin);
    }

    const { data: sub } = supabase.auth.onAuthStateChange((_evt: string, newSession: Session | null) => {
      if (!mounted) return;
      const uid = newSession?.user?.id ?? null;

      if (uid === currentUid) {
        setSession(newSession);
        return;
      }

      currentUid = uid;
      setSession(newSession);

      if (uid) {
        setLoading(true);
        setTimeout(() => {
          if (!mounted) return;
          loadUserData(uid, newSession?.user?.email).finally(() => {
            if (mounted) setLoading(false);
          });
        }, 0);
      } else {
        setProfile(null);
        setRoles([]);
        setIsAdminFlag(false);
        setLoading(false);
      }
    });

    supabase.auth
      .getSession()
      .then(({ data }: { data: { session: Session | null } }) => {
        if (!mounted) return;
        if (currentUid === null) {
          const uid = data.session?.user?.id ?? null;
          currentUid = uid;
          setSession(data.session);
          if (uid) {
            loadUserData(uid, data.session?.user?.email).finally(() => {
              if (mounted) setLoading(false);
            });
          } else {
            setLoading(false);
          }
        }
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const refresh = async () => {
    if (session?.user) await loadUserData(session.user.id, session.user.email);
  };

  const setAdminBearerSession = useCallback((adm: AdminBearerSession | null) => {
    setDbAuthToken(adm?.token ?? null);
    setAdminBearer(adm);
    if (typeof window !== "undefined") {
      try {
        if (adm) {
          window.sessionStorage.removeItem("smfta_admin_logged_out");
          window.localStorage.setItem(ADMIN_BEARER_STORAGE_KEY, JSON.stringify(adm));
        } else {
          window.localStorage.removeItem(ADMIN_BEARER_STORAGE_KEY);
        }
      } catch {}
    }
  }, []);

  const signOut = async () => {
    setAdminBearer(null);
    setDbAuthToken(null);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(ADMIN_BEARER_STORAGE_KEY);
      } catch {}
    }
    try {
      await supabase.auth.signOut();
    } catch (e) {
      console.error("[auth] signOut failed", e);
    }
    setSession(null);
    setProfile(null);
    setRoles([]);
    setIsAdminFlag(false);
    setLoadError(null);
    setLoading(false);
  };

  // Synthesize in-memory session when authenticated via server-verified admin Bearer token
  const activeSession = useMemo<Session | null>(() => {
    if (session) return session;
    if (!adminBearer) return null;
    return {
      access_token: adminBearer.token,
      refresh_token: "",
      expires_in: 43200,
      expires_at: Math.floor(adminBearer.expiresAt / 1000),
      token_type: "bearer",
      user: {
        id: adminBearer.id,
        email: adminBearer.email,
        aud: "authenticated",
        role: "authenticated",
        app_metadata: { provider: "email" },
        user_metadata: { full_name: adminBearer.name },
        created_at: "2026-01-01T00:00:00.000Z",
      } as User,
    } as Session;
  }, [session, adminBearer]);

  const activeProfile = useMemo<Profile | null>(() => {
    if (profile) return profile;
    if (!adminBearer) return null;
    return {
      id: adminBearer.id,
      name: adminBearer.name,
      email: adminBearer.email,
      avatar_url: null,
    };
  }, [profile, adminBearer]);

  const isAdmin = Boolean(adminBearer) || isAdminFlag;
  const isStaff = isAdmin || roles.includes("moderator");
  // Keep isSuperAdmin alias equal to isAdmin so existing components continue working without a separate Super Admin tier.
  const isSuperAdmin = isAdmin;

  const activeRoles = useMemo<AppRole[]>(
    () => (isAdmin && !roles.includes("admin") ? ["admin", ...roles] : roles),
    [isAdmin, roles],
  );

  return (
    <Ctx.Provider
      value={{
        session: activeSession,
        user: activeSession?.user ?? null,
        profile: activeProfile,
        roles: activeRoles,
        loading,
        loadError: adminBearer ? null : loadError,
        isAdmin,
        isStaff,
        isSuperAdmin,
        setAdminBearerSession,
        refresh,
        signOut,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth must be inside AuthProvider");
  return c;
}

export async function logActivity(
  action: string,
  entity?: string,
  entityId?: string,
  meta: Record<string, unknown> = {},
) {
  try {
    const { data } = await supabase.auth.getUser();
    if (!data.user) return;
    await supabase.from("activity_log").insert({
      user_id: data.user.id,
      action,
      entity: entity ?? null,
      entity_id: entityId ?? null,
      meta: meta as never,
    });
  } catch (e) {
    console.warn("[activity_log]", e);
  }
}
