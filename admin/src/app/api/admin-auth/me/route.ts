import { NextResponse } from "next/server";
import {
  clearAdminTokenCookie,
  getAdminTokenFromCookies,
  getBackendUrl,
} from "@/lib/serverAuth";

export async function GET() {
  const token = await getAdminTokenFromCookies();
  if (!token) {
    return NextResponse.json({ message: "Not authenticated" }, { status: 401 });
  }

  try {
    const backendRes = await fetch(`${getBackendUrl()}/api/admin/me`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
    });

    const data = await backendRes.json().catch(() => null);
    if (!backendRes.ok) {
      const res = NextResponse.json(
        { message: data?.message || "Session expired" },
        { status: backendRes.status }
      );
      if (backendRes.status === 401 || backendRes.status === 403) {
        clearAdminTokenCookie(res);
      }
      return res;
    }

    return NextResponse.json(data, { status: 200 });
  } catch {
    return NextResponse.json(
      { message: "Unable to reach authentication server." },
      { status: 502 }
    );
  }
}
