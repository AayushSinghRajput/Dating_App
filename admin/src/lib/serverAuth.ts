import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const ADMIN_COOKIE_NAME = "admin_token";
export const ADMIN_REFRESH_COOKIE_NAME = "admin_refresh_token";

export function getBackendUrl(): string {
  return (
    process.env.BACKEND_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:5000"
  ).replace(/\/+$/, "");
}

function baseCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export function setAdminTokenCookie(res: NextResponse, token: string): void {
  res.cookies.set(ADMIN_COOKIE_NAME, token, baseCookieOptions(60 * 15));
}

export function setAdminRefreshCookie(res: NextResponse, refreshToken: string): void {
  res.cookies.set(
    ADMIN_REFRESH_COOKIE_NAME,
    refreshToken,
    baseCookieOptions(60 * 60 * 24 * 30)
  );
}

export function clearAdminCookies(res: NextResponse): void {
  res.cookies.set(ADMIN_COOKIE_NAME, "", baseCookieOptions(0));
  res.cookies.set(ADMIN_REFRESH_COOKIE_NAME, "", baseCookieOptions(0));
}

export async function getAdminTokensFromCookies(): Promise<{
  token: string | null;
  refreshToken: string | null;
}> {
  const cookieStore = await cookies();
  return {
    token: cookieStore.get(ADMIN_COOKIE_NAME)?.value || null,
    refreshToken: cookieStore.get(ADMIN_REFRESH_COOKIE_NAME)?.value || null,
  };
}

export async function refreshAdminSession(
  refreshToken: string
): Promise<{ token: string; refreshToken: string } | null> {
  try {
    const res = await fetch(`${getBackendUrl()}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data?.token || !data?.refreshToken) return null;
    return { token: data.token, refreshToken: data.refreshToken };
  } catch {
    return null;
  }
}
