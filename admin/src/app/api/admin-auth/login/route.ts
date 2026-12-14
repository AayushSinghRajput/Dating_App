import { NextRequest, NextResponse } from "next/server";
import {
  getBackendUrl,
  setAdminRefreshCookie,
  setAdminTokenCookie,
} from "@/lib/serverAuth";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const backendRes = await fetch(`${getBackendUrl()}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const data = await backendRes.json().catch(() => null);
    if (!backendRes.ok) {
      return NextResponse.json(
        { message: data?.message || "Login failed" },
        { status: backendRes.status }
      );
    }

    const isAdmin = Boolean(data?.user?.isAdmin ?? data?.isAdmin);
    if (!isAdmin || !data?.token) {
      return NextResponse.json(
        { message: "Access Denied: This account does not have admin privileges." },
        { status: 403 }
      );
    }

    const user = data.user || {
      id: data._id,
      username: data.username,
      email: data.email,
      isAdmin: true,
    };

    const res = NextResponse.json({ user }, { status: 200 });
    setAdminTokenCookie(res, data.token);
    if (data.refreshToken) {
      setAdminRefreshCookie(res, data.refreshToken);
    }
    return res;
  } catch {
    return NextResponse.json(
      { message: "Unable to reach authentication server." },
      { status: 502 }
    );
  }
}
