"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { useRouter, usePathname } from "next/navigation";
import { adminApi } from "@/lib/api";
import { clearAllCache } from "@/lib/cache";

interface AdminUser {
  id: string;
  username: string;
  email: string;
  isAdmin: boolean;
}

interface AuthContextType {
  user: AdminUser | null;
  token: string | null;
  isLoading: boolean;
  login: (email: string, pass: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  const logout = useCallback(async () => {
    if (typeof window !== "undefined") {
      localStorage.removeItem("adminToken");
      localStorage.removeItem("adminUser");
    }
    await adminApi.logout();
    clearAllCache();
    setToken(null);
    setUser(null);
    router.push("/login");
  }, [router]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Clean up any legacy client-stored token from pre-cookie sessions.
    localStorage.removeItem("adminToken");
    localStorage.removeItem("adminUser");

    if (pathname === "/login") {
      setIsLoading(false);
      return;
    }

    if (user) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    adminApi
      .getMe()
      .then((res) => {
        if (cancelled) return;
        if (res?.user) {
          setUser(res.user);
        } else {
          logout();
        }
      })
      .catch(() => {
        if (!cancelled) logout();
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [logout, pathname, user]);

  const login = async (email: string, pass: string) => {
    const data = await adminApi.login(email, pass);
    const adminUserData: AdminUser = {
      id: data.user.id || data.user._id,
      username: data.user.username,
      email: data.user.email,
      isAdmin: data.user.isAdmin,
    };
    setToken(null);
    setUser(adminUserData);
    router.push("/");
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
