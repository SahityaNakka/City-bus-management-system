import { createContext, useCallback, useEffect, useMemo, useState } from "react";
import { fetchCurrentUser, loginUser, registerUser } from "../api/auth";
import { TOKEN_STORAGE_KEY, USER_STORAGE_KEY } from "../utils/constants";

export const AuthContext = createContext(null);

function clearTransientSessionCaches() {
  try {
    sessionStorage.removeItem("cbms_checkout_draft");
  } catch {
    // Ignore storage errors
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const raw = localStorage.getItem(USER_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY));
  const [loading, setLoading] = useState(Boolean(localStorage.getItem(TOKEN_STORAGE_KEY)));

  const persistSession = useCallback((nextToken, nextUser) => {
    clearTransientSessionCaches();
    localStorage.setItem(TOKEN_STORAGE_KEY, nextToken);
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(nextUser));
    setToken(nextToken);
    setUser(nextUser);
    window.dispatchEvent(new CustomEvent("cbms:auth-changed", { detail: { userId: nextUser?.id } }));
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    clearTransientSessionCaches();
    setToken(null);
    setUser(null);
    window.dispatchEvent(new CustomEvent("cbms:auth-changed", { detail: null }));
  }, []);

  useEffect(() => {
    let mounted = true;
    async function hydrate() {
      if (!token) {
        setLoading(false);
        return;
      }
      try {
        const current = await fetchCurrentUser();
        if (mounted) {
          localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(current));
          setUser(current);
        }
      } catch {
        if (mounted) {
          logout();
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    hydrate();
    return () => {
      mounted = false;
    };
  }, [token, logout]);

  const login = useCallback(
    async (credentials) => {
      const data = await loginUser(credentials);
      persistSession(data.access_token, data.user);
      return data.user;
    },
    [persistSession]
  );

  const register = useCallback(
    async (payload) => {
      const data = await registerUser(payload);
      persistSession(data.access_token, data.user);
      return data.user;
    },
    [persistSession]
  );

  const value = useMemo(
    () => ({
      user,
      token,
      loading,
      isAuthenticated: Boolean(token && user),
      login,
      register,
      logout,
    }),
    [user, token, loading, login, register, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
