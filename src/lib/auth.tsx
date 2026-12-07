import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type AppRole = "admin" | "moderator" | "viewer";

type Profile = { id: string; name: string | null; email: string | null; avatar_url: string | null };

type AuthCtx = {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  roles: AppRole[];
  loading: boolean;
  /** A6 — loadUserData ফেল করলে এখানে বাংলা মেসেজ থাকে; loading আটকে থাকে না। */
  loadError: string | null;
  isAdmin: boolean;
  isStaff: boolean; // admin or moderator
  isSuperAdmin: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // S4 — admin-এর একমাত্র সংজ্ঞা: `admin_access` টেবিল। `user_roles`-এ
  // "admin" রোল থাকলেই কেউ অ্যাডমিন নয়; `super_admins` শুধু সার্ভার
  // গার্ডের (admin-guard.server.ts) legacy fallback।
  const loadUserData = async (uid: string) => {
    // A6 — try/catch ছাড়া এখানে থ্রো করলে loading আর শেষ হতো না, অ্যাডমিনে
    // চিরকাল স্পিনার ঘুরতো। এখন কোনো থ্রো বাইরে যায় না: এরর ধরে বাংলা
    // মেসেজ দেখানো হয় আর loading সবসময় শেষ হয়।
    try {
      setLoadError(null);
      const [{ data: p }, { data: r }, { data: adminAccess }] = await Promise.all([
        supabase.from("profiles").select("id,name,email,avatar_url").eq("id", uid).maybeSingle(),
        supabase.from("user_roles").select("role").eq("user_id", uid),
        (supabase as any).from("admin_access").select("user_id").eq("user_id", uid).maybeSingle(),
      ]);
      setProfile(p ?? null);
      setRoles(((r ?? []) as { role: AppRole }[]).map((x) => x.role));
      setIsSuperAdmin(!!adminAccess);
    } catch (e) {
      console.error("[auth] loadUserData failed", e);
      setProfile(null);
      setRoles([]);
      setIsSuperAdmin(false);
      setLoadError(
        "প্রোফাইল লোড করা যায়নি — সংযোগে সমস্যা হয়েছে। পেজটি রিফ্রেশ করে আবার চেষ্টা করুন।",
      );
    }
  };

  useEffect(() => {
    let mounted = true;
    let currentUid: string | null = null;

    // Listener FIRST so we never miss the INITIAL_SESSION broadcast after
    // getSession resolves. Supabase v2 fires INITIAL_SESSION on the first
    // onAuthStateChange tick when a session exists in storage.
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, newSession) => {
      if (!mounted) return;
      const uid = newSession?.user?.id ?? null;

      // Token refresh / tab re-focus fires this with the SAME user — never
      // flip back to loading in that case, or in-progress admin forms unmount
      // and everything typed is lost.
      if (uid === currentUid) {
        setSession(newSession);
        return;
      }

      currentUid = uid;
      setSession(newSession);

      if (uid) {
        setLoading(true);
        // Defer to next tick so React commits the session change first —
        // otherwise screens that read `profile` race the loadUserData result.
        setTimeout(() => {
          if (!mounted) return;
          loadUserData(uid).finally(() => {
            if (mounted) setLoading(false);
          });
        }, 0);
      } else {
        setProfile(null);
        setRoles([]);
        setIsSuperAdmin(false);
        setLoading(false);
      }
    });

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      // getSession() reads localStorage synchronously under the hood, so
      // by the time we land here the onAuthStateChange INITIAL_SESSION has
      // already fired. Only seed state when nothing landed yet — this
      // avoids a duplicate loadUserData call.
      if (currentUid === null) {
        const uid = data.session?.user?.id ?? null;
        currentUid = uid;
        setSession(data.session);
        if (uid) {
          loadUserData(uid).finally(() => {
            if (mounted) setLoading(false);
          });
        } else {
          setLoading(false);
        }
      }
    }).catch(() => {
      if (mounted) setLoading(false);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const refresh = async () => {
    if (session?.user) await loadUserData(session.user.id);
  };

  const signOut = async () => {
    // U4 — লগআউট আসল: সাইন-আউটের পর লোকাল স্টেটও সঙ্গে সঙ্গে ছাড়া হয়,
    // শুধু Supabase কলের ওপর ভরসা করা হয় না।
    try {
      await supabase.auth.signOut();
    } catch (e) {
      console.error("[auth] signOut failed", e);
    }
    setSession(null);
    setProfile(null);
    setRoles([]);
    setIsSuperAdmin(false);
    setLoadError(null);
    setLoading(false);
  };

  const isAdmin = isSuperAdmin;
  const isStaff = isSuperAdmin;

  return (
    <Ctx.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        roles,
        loading,
        loadError,
        isAdmin,
        isStaff,
        isSuperAdmin,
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
