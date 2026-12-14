import { NextResponse } from "next/server";
import {
  clearAdminCookies,
  getAdminTokensFromCookies,
  getBackendUrl,
} from "@/lib/serverAuth";

export async function POST() {
  const { refreshToken } = await getAdminTokensFromCookies();
  if (refreshToken) {
    await fetch(`${getBackendUrl()}/api/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    }).catch(() => {});
  }

  const res = NextResponse.json({ message: "Logged out" }, { status: 200 });
  clearAdminCookies(res);
  return res;
}
