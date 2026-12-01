"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase/client";
import type { UserDoc } from "@/schemas";
import type { AuthMePayload, RolePermissions } from "@/types";

export interface AuthUserSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  photoURL: string | null;
}

export type AuthProfileStatus =
  | "loading"
  | "unauthenticated"
  | "active"
  | "missing_profile"
  | "pending"
  | "suspended"
  | "email_unverified"
  | "error";

export type WorkspaceDataMode = "live" | "synthetic";

interface AuthContextValue {
  user: AuthUserSummary | null;
  profile: UserDoc | null;
  permissions: RolePermissions | null;
  authStatus: AuthProfileStatus;
  profileError: string | null;
  loading: boolean;
  signingIn: boolean;
  authError: string | null;
  dataMode: WorkspaceDataMode;
  setDataMode: (mode: WorkspaceDataMode) => void;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  refreshProfile: () => Promise<void>;
  registerPendingProfile: (input?: {
    displayName?: string;
    department?: string;
  }) => Promise<{ ok: boolean; error?: string; profile?: UserDoc }>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function mapFirebaseUser(user: User | null): AuthUserSummary | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    emailVerified: user.emailVerified,
    photoURL: user.photoURL,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [rawUser, setRawUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserDoc | null>(null);
  const [permissions, setPermissions] = useState<RolePermissions | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthProfileStatus>("loading");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [dataMode, setDataModeState] = useState<WorkspaceDataMode>("synthetic");

  const loadBackendProfile = useCallback(async (firebaseUser: User | null) => {
    if (!firebaseUser) {
      setProfile(null);
      setPermissions(null);
      setAuthStatus("unauthenticated");
      setProfileError(null);
      setDataModeState("synthetic");
      return;
    }

    if (!firebaseUser.emailVerified) {
      setProfile(null);
      setPermissions(null);
      setAuthStatus("email_unverified");
      setProfileError("Your Google/Firebase email address is not verified.");
      setDataModeState("synthetic");
      return;
    }

    setAuthStatus("loading");
    setProfileError(null);

    try {
      const idToken = await firebaseUser.getIdToken();
      const res = await fetch("/api/auth/me", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
        cache: "no-store",
      });

      const json = (await res.json()) as {
        success: boolean;
        data?: AuthMePayload;
        error?: { code?: string; message?: string };
      };

      if (res.ok && json.success && json.data) {
        setProfile(json.data.profile);
        setPermissions(json.data.permissions);
        setAuthStatus("active");
        setProfileError(null);
        setDataModeState("live");
        return;
      }

      const code = json.error?.code;
      const message = json.error?.message ?? `Authentication check failed (${res.status}).`;

      setProfile(null);
      setPermissions(null);
      setDataModeState("synthetic");

      if (code === "USER_PROFILE_NOT_FOUND") {
        setAuthStatus("missing_profile");
        setProfileError(message);
      } else if (code === "USER_PROFILE_PENDING") {
        setAuthStatus("pending");
        setProfileError(message);
      } else if (code === "USER_PROFILE_SUSPENDED") {
        setAuthStatus("suspended");
        setProfileError(message);
      } else if (code === "EMAIL_NOT_VERIFIED") {
        setAuthStatus("email_unverified");
        setProfileError(message);
      } else {
        setAuthStatus("error");
        setProfileError(message);
      }
    } catch (error) {
      setProfile(null);
      setPermissions(null);
      setAuthStatus("error");
      setDataModeState("synthetic");
      setProfileError(
        error instanceof Error ? error.message : "Failed to verify user profile with server."
      );
    }
  }, []);

  useEffect(() => {
    const auth = getFirebaseAuth();
    const unsubscribe = onAuthStateChanged(
      auth,
      (firebaseUser) => {
        setRawUser(firebaseUser);
        setLoading(false);
        void loadBackendProfile(firebaseUser);
      },
      (error) => {
        setAuthError(error.message || "Authentication listener failed.");
        setAuthStatus("error");
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, [loadBackendProfile]);

  const setDataMode = useCallback(
    (mode: WorkspaceDataMode) => {
      if (mode === "live" && authStatus !== "active") {
        setDataModeState("synthetic");
        return;
      }
      setDataModeState(mode);
    },
    [authStatus]
  );

  const refreshProfile = useCallback(async () => {
    await loadBackendProfile(rawUser);
  }, [loadBackendProfile, rawUser]);

  const registerPendingProfile = useCallback(
    async (input?: { displayName?: string; department?: string }) => {
      if (!rawUser) {
        return { ok: false, error: "Sign in with Firebase Authentication first." };
      }
      try {
        const idToken = await rawUser.getIdToken();
        const res = await fetch("/api/auth/register", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${idToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(input ?? {}),
        });
        const json = (await res.json()) as {
          success: boolean;
          data?: { profile: UserDoc };
          error?: { message?: string };
        };
        if (!res.ok || !json.success || !json.data) {
          return {
            ok: false,
            error: json.error?.message ?? `Profile registration failed (${res.status}).`,
          };
        }

        await loadBackendProfile(rawUser);
        return { ok: true, profile: json.data.profile };
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof Error ? error.message : "Failed to register viewer profile.",
        };
      }
    },
    [loadBackendProfile, rawUser]
  );

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      const auth = getFirebaseAuth();
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await signInWithPopup(auth, provider);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to sign in with Google.";
      setAuthError(message);
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    try {
      const auth = getFirebaseAuth();
      await signOut(auth);
      setProfile(null);
      setPermissions(null);
      setAuthStatus("unauthenticated");
      setDataModeState("synthetic");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to sign out.";
      setAuthError(message);
    }
  }, []);

  const getIdToken = useCallback(
    async (forceRefresh = false) => {
      if (!rawUser) return null;
      return rawUser.getIdToken(forceRefresh);
    },
    [rawUser]
  );

  const clearError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        user: mapFirebaseUser(rawUser),
        profile,
        permissions,
        authStatus,
        profileError,
        loading,
        signingIn,
        authError,
        dataMode,
        setDataMode,
        signInWithGoogle,
        signOutUser,
        getIdToken,
        refreshProfile,
        registerPendingProfile,
        clearError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return ctx;
}
