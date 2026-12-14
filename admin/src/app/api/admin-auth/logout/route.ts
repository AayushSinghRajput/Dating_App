import { NextResponse } from "next/server";
import { clearAdminTokenCookie } from "@/lib/serverAuth";

export async function POST() {
  const res = NextResponse.json({ message: "Logged out" }, { status: 200 });
  clearAdminTokenCookie(res);
  return res;
}
