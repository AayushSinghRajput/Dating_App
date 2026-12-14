import { NextResponse } from "next/server";
import {
  clearAdminCookies,
  getAdminTokensFromCookies,
  getBackendUrl,
  refreshAdminSession,
  setAdminRefreshCookie,
  setAdminTokenCookie,
} from "@/lib/serverAuth";

export async function GET() {
  const { token, refreshToken } = await getAdminTokensFromCookies();
  if (!token && !refreshToken) {
    return NextResponse.json({ message: "Not authenticated" }, { status: 401 });
  }

  try {
    let activeToken = token;
    let rotatedTokens: { token: string; refreshToken: string } | null = null;

    if (!activeToken && refreshToken) {
      rotatedTokens = await refreshAdminSession(refreshToken);
      activeToken = rotatedTokens?.token || null;
    }

    if (!activeToken) {
      const res = NextResponse.json({ message: "Session expired" }, { status: 401 });
      clearAdminCookies(res);
      return res;
    }

    let backendRes = await fetch(`${getBackendUrl()}/api/admin/me`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${activeToken}`,
      },
      cache: "no-store",
    });

    if (backendRes.status === 401 && refreshToken && !rotatedTokens) {
      rotatedTokens = await refreshAdminSession(refreshToken);
      if (rotatedTokens) {
        backendRes = await fetch(`${getBackendUrl()}/api/admin/me`, {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${rotatedTokens.token}`,
          },
          cache: "no-store",
        });
      }
    }

    const data = await backendRes.json().catch(() => null);
    if (!backendRes.ok) {
      const res = NextResponse.json(
        { message: data?.message || "Session expired" },
        { status: backendRes.status }
      );
      if (backendRes.status === 401 || backendRes.status === 403) {
        clearAdminCookies(res);
      }
      return res;
    }

    const res = NextResponse.json(data, { status: 200 });
    if (rotatedTokens) {
      setAdminTokenCookie(res, rotatedTokens.token);
      setAdminRefreshCookie(res, rotatedTokens.refreshToken);
    }
    return res;
  } catch {
    return NextResponse.json(
      { message: "Unable to reach authentication server." },
      { status: 502 }
    );
  }
}
