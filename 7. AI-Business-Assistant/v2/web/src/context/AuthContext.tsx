import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiClient } from "@/lib/api";
import type { AuthenticatedUserInfo, DataProfile } from "@/lib/types";
import {
  clampActiveProfile,
  clearSessionToken,
  persistSessionToken,
  readSessionToken,
  restoreSessionFromApi,
  SESSION_EXPIRED_MESSAGE,
} from "./authHelpers";

export * from "./authHelpers";

export interface AuthContextValue {
  user: AuthenticatedUserInfo | null;
  token: string | null;
  isLoading: boolean;
  activeProfile: DataProfile;
  setActiveProfile: (profile: DataProfile) => void;
  login: (username: string, password: string) => Promise<AuthenticatedUserInfo>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  clearFlashError: () => void;
  transientError: string | null;
  flashError: string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(() => readSessionToken());
  const [user, setUser] = useState<AuthenticatedUserInfo | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(readSessionToken()));
  const [activeProfile, setActiveProfileState] = useState<DataProfile>("real");
  const [flashError, setFlashError] = useState<string | null>(null);
  const [transientError, setTransientError] = useState<string | null>(null);

  const handleUnauthorized = useCallback(() => {
    clearSessionToken();
    apiClient.setToken(null);
    setToken(null);
    setUser(null);
    setTransientError(null);
    setFlashError(SESSION_EXPIRED_MESSAGE);
  }, []);

  useEffect(() => {
    apiClient.setUnauthorizedHandler(handleUnauthorized);
    return () => {
      apiClient.setUnauthorizedHandler(undefined);
    };
  }, [handleUnauthorized]);

  const refreshMe = useCallback(async () => {
    const storedToken = token ?? readSessionToken();
    if (!storedToken) {
      apiClient.setToken(null);
      setUser(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    apiClient.setToken(storedToken);

    const result = await restoreSessionFromApi(
      storedToken,
      () => apiClient.getMe(),
      () => {
        clearSessionToken();
        apiClient.setToken(null);
      }
    );

    setToken(result.token);
    setUser(result.user);
    setFlashError(result.flashError);
    setTransientError(result.transientError);

    if (result.user) {
      setActiveProfileState((prev) =>
        clampActiveProfile(prev, result.user?.allowed_profiles)
      );
    }

    setIsLoading(false);
  }, [token]);

  useEffect(() => {
    void refreshMe();
    // Run once on initial mount to restore F5 session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setActiveProfile = useCallback(
    (requested: DataProfile) => {
      setActiveProfileState(clampActiveProfile(requested, user?.allowed_profiles));
    },
    [user?.allowed_profiles]
  );

  const login = useCallback(
    async (username: string, password: string): Promise<AuthenticatedUserInfo> => {
      setFlashError(null);
      setTransientError(null);
      const res = await apiClient.login({ username, password });
      persistSessionToken(res.access_token);
      apiClient.setToken(res.access_token);
      setToken(res.access_token);
      setUser(res.user);
      setActiveProfileState(clampActiveProfile(null, res.user.allowed_profiles));
      return res.user;
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      if (apiClient && token) {
        await apiClient.logout();
      }
    } catch {
      // Best-effort server logout; always clear client session
    } finally {
      clearSessionToken();
      apiClient.setToken(null);
      setToken(null);
      setUser(null);
      setTransientError(null);
      setFlashError(null);
    }
  }, [token]);

  const clearFlashError = useCallback(() => {
    setFlashError(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        activeProfile,
        setActiveProfile,
        login,
        logout,
        refreshMe,
        clearFlashError,
        transientError,
        flashError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
