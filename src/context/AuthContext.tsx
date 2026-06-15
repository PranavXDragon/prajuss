import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

const AUTH_SESSION_KEY = "vyvora-auth-session";
const AUTH_USERS_KEY = "vyvora-users";

const createLocalUser = (email: string): User => ({
  id: crypto.randomUUID(),
  aud: "authenticated",
  role: "authenticated",
  email,
  email_confirmed_at: new Date().toISOString(),
  phone: "",
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  last_sign_in_at: new Date().toISOString(),
  app_metadata: { provider: "local" },
  user_metadata: {},
  identities: [],
  factors: [],
} as unknown as User);

const createLocalSession = (user: User): Session => ({
  access_token: "local-access-token",
  refresh_token: "local-refresh-token",
  expires_in: 60 * 60 * 24,
  expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 24,
  token_type: "bearer",
  user,
} as unknown as Session);

const readStoredSession = (): Session | null => {
  if (typeof window === "undefined") return null;

  try {
    const stored = window.localStorage.getItem(AUTH_SESSION_KEY);
    return stored ? (JSON.parse(stored) as Session) : null;
  } catch {
    return null;
  }
};

const readStoredUsers = (): Record<string, string> => {
  if (typeof window === "undefined") return {};

  try {
    const stored = window.localStorage.getItem(AUTH_USERS_KEY);
    return stored ? (JSON.parse(stored) as Record<string, string>) : {};
  } catch {
    return {};
  }
};

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signInWithPassword: (email: string, password: string) => Promise<{ error: string | null }>;
  signUpWithPassword: (email: string, password: string) => Promise<{ error: string | null }>;
  signInWithOAuth: (provider: "google" | "github") => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(() => readStoredSession());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const storedSession = readStoredSession();
    if (storedSession) {
      setSession(storedSession);
      setLoading(false);
      return;
    }

    if (!supabase || !isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setLoading(false);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      if (session) {
        window.localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
      } else {
        window.localStorage.removeItem(AUTH_SESSION_KEY);
      }
    }
  }, [session]);

  const value = useMemo<AuthContextType>(
    () => ({
      user: session?.user ?? null,
      session,
      loading,
      signInWithPassword: async (email, password) => {
        const normalizedEmail = email.trim().toLowerCase();

        if (supabase && isSupabaseConfigured) {
          const { error } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
          return { error: error?.message ?? null };
        }

        const users = readStoredUsers();
        const storedPassword = users[normalizedEmail];

        if (!storedPassword || storedPassword !== password) {
          return { error: "Invalid email or password." };
        }

        const localUser = createLocalUser(normalizedEmail);
        const localSession = createLocalSession(localUser);
        setSession(localSession);
        return { error: null };
      },
      signUpWithPassword: async (email, password) => {
        const normalizedEmail = email.trim().toLowerCase();

        if (supabase && isSupabaseConfigured) {
          const { error } = await supabase.auth.signUp({ email: normalizedEmail, password });
          return { error: error?.message ?? null };
        }

        const users = readStoredUsers();
        if (users[normalizedEmail]) {
          return { error: "An account with this email already exists." };
        }

        const nextUsers = { ...users, [normalizedEmail]: password };
        window.localStorage.setItem(AUTH_USERS_KEY, JSON.stringify(nextUsers));

        const localUser = createLocalUser(normalizedEmail);
        const localSession = createLocalSession(localUser);
        setSession(localSession);
        return { error: null };
      },
      signInWithOAuth: async (provider) => {
        if (!supabase || !isSupabaseConfigured) {
          return { error: "OAuth sign-in is unavailable in local mode. Use email and password instead." };
        }

        const { error } = await supabase.auth.signInWithOAuth({
          provider,
          options: { redirectTo: `${window.location.origin}/` },
        });
        return { error: error?.message ?? null };
      },
      signOut: async () => {
        setSession(null);
        if (supabase && isSupabaseConfigured) {
          await supabase.auth.signOut();
        }
      },
    }),
    [loading, session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
};
