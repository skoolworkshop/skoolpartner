import "server-only";

import { createServiceSupabase } from "@/lib/supabase/server";

import { beoordeelBeheeractie, type Account, type Beheeractie, type Oordeel } from "./hoofdbeheer";

async function laadAccount(id: string): Promise<Account | null> {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("profiles")
    .select("id, is_admin, is_super_admin, is_blocked")
    .eq("id", id)
    .maybeSingle();
  const rij = data as { id: string; is_admin: boolean; is_super_admin: boolean; is_blocked: boolean } | null;
  return rij
    ? { id: rij.id, isAdmin: Boolean(rij.is_admin), isSuperAdmin: Boolean(rij.is_super_admin), isBlocked: Boolean(rij.is_blocked) }
    : null;
}

/** Leest de actuele rechten uit de database en past de regels toe. */
export async function controleerBeheeractie(actie: Beheeractie, doorId: string, doelId: string): Promise<Oordeel> {
  if (!doelId) return { ok: false, message: "Gebruiker niet gevonden." };
  const [door, doel] = await Promise.all([laadAccount(doorId), laadAccount(doelId)]);
  if (!door || !door.isAdmin || door.isBlocked) return { ok: false, message: "Onvoldoende rechten." };
  if (!doel) return { ok: false, message: "Gebruiker niet gevonden." };

  const supabase = createServiceSupabase();
  const { count } = await supabase
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("is_super_admin", true)
    .eq("is_admin", true)
    .eq("is_blocked", false);

  return beoordeelBeheeractie({ actie, door, doel, actieveHoofdbeheerders: count ?? 0 });
}
