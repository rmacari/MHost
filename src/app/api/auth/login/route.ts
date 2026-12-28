import { NextResponse } from "next/server";
import { createSessionCookie, getAdminCredentials } from "@/lib/auth";

export async function POST(req: Request) {
  const body = (await req.json()) as { username?: string; password?: string };
  const creds = getAdminCredentials();

  if (
    body.username?.trim() === creds.user &&
    body.password === creds.pass
  ) {
    await createSessionCookie(creds.user);
    return NextResponse.json({ ok: true, user: creds.user });
  }

  return NextResponse.json(
    { ok: false, error: "Usuário ou senha incorretos." },
    { status: 401 }
  );
}
