"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { CUSTOMER_PREVIEW_COOKIE, requireAdmin } from "@/lib/auth/session";
import { createServiceSupabase } from "@/lib/supabase/server";

/**
 * Stopt met meekijken en gaat terug naar de organisatie van die klant, daar
 * waar je op "Ga naar klantportaal" klikte.
 */
export async function stopCustomerPreview() {
  await requireAdmin();
  const cookieStore = await cookies();
  const klantId = cookieStore.get(CUSTOMER_PREVIEW_COOKIE)?.value ?? null;
  cookieStore.delete(CUSTOMER_PREVIEW_COOKIE);

  if (klantId) {
    const { data } = await createServiceSupabase()
      .from("organization_members")
      .select("organization_id")
      .eq("user_id", klantId)
      .eq("status", "active")
      .order("created_at")
      .limit(1)
      .maybeSingle();
    if (data?.organization_id) redirect(`/admin/organisaties/${data.organization_id}?tab=gebruikers`);
  }
  redirect("/admin/organisaties");
}
