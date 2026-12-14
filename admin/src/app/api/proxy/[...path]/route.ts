import { NextRequest, NextResponse } from "next/server";
import {
  clearAdminCookies,
  getAdminTokensFromCookies,
  getBackendUrl,
  refreshAdminSession,
  setAdminRefreshCookie,
  setAdminTokenCookie,
} from "@/lib/serverAuth";

async function proxyRequest(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { token, refreshToken } = await getAdminTokensFromCookies();
  if (!token && !refreshToken) {
    return NextResponse.json({ message: "Not authenticated" }, { status: 401 });
  }

  const { path } = await context.params;
  const targetPath = path.map((segment) => encodeURIComponent(segment)).join("/");
  const targetUrl = `${getBackendUrl()}/api/${targetPath}${req.nextUrl.search}`;

  const method = req.method.toUpperCase();
  const body =
    method === "GET" || method === "HEAD" ? undefined : await req.arrayBuffer();

  const buildHeaders = (bearer: string) => {
    const headers = new Headers();
    const contentType = req.headers.get("content-type");
    headers.set("Content-Type", contentType || "application/json");
    headers.set("Authorization", `Bearer ${bearer}`);
    return headers;
  };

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

    let backendRes = await fetch(targetUrl, {
      method,
      headers: buildHeaders(activeToken),
      body,
      cache: "no-store",
    });

    if (backendRes.status === 401 && refreshToken && !rotatedTokens) {
      rotatedTokens = await refreshAdminSession(refreshToken);
      if (rotatedTokens) {
        backendRes = await fetch(targetUrl, {
          method,
          headers: buildHeaders(rotatedTokens.token),
          body,
          cache: "no-store",
        });
      }
    }

    const responseText = await backendRes.text();
    const res = new NextResponse(responseText, {
      status: backendRes.status,
      headers: {
        "Content-Type":
          backendRes.headers.get("content-type") || "application/json",
      },
    });

    if (backendRes.status === 401) {
      clearAdminCookies(res);
    } else if (rotatedTokens) {
      setAdminTokenCookie(res, rotatedTokens.token);
      setAdminRefreshCookie(res, rotatedTokens.refreshToken);
    }
    return res;
  } catch {
    return NextResponse.json(
      { message: "Unable to reach backend server." },
      { status: 502 }
    );
  }
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
