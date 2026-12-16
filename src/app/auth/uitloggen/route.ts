import { NextResponse, type NextRequest } from "next/server";

import { createServerSupabase } from "@/lib/supabase/server";
import { ACTIVE_ORGANIZATION_COOKIE } from "@/lib/auth/session";

export async function POST(request: NextRequest) {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();

  // Alleen terug naar een uitnodiging; elk ander doel wordt het inlogscherm.
  let doel = "/inloggen";
  try {
    const form = await request.formData();
    const volgende = String(form.get("volgende") ?? "");
    if (/^\/uitnodiging\/[A-Za-z0-9_-]{16,200}$/.test(volgende)) doel = volgende;
  } catch {
    // Geen formulier meegestuurd: gewoon naar inloggen.
  }

  const response = NextResponse.redirect(new URL(doel, request.nextUrl.origin), {
    status: 303,
  });
  response.cookies.delete(ACTIVE_ORGANIZATION_COOKIE);
  return response;
}
