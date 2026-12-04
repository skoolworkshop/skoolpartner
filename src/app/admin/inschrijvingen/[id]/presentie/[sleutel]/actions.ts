"use server";

import { requireAdmin } from "@/lib/auth/session";
import { presentieVoorIndeling, restAanwezig, tekenAf } from "@/lib/inschrijving/aanwezigheid";
import type { Aanwezigheid } from "@/lib/inschrijving/cellen";
import type { PresentieIndeling } from "@/lib/inschrijving/presentie";
import type { AftekenAntwoord } from "@/components/presentie/presentie-lijst";

/**
 * Corrigeren door een beheerder van Skool Workshop. Zelfde regels als via de
 * link, maar ingelogd: in het logboek staat dan wie het was.
 */

function leesStatus(waarde: unknown): Aanwezigheid | null {
  return waarde === "aanwezig" || waarde === "afwezig" ? waarde : null;
}

export async function tekenAfBeheerAction(
  dagId: string,
  sleutel: string,
  invoer: { sessieId: string; deelnemerId: string; status: Aanwezigheid | null; verwacht: Aanwezigheid | null },
): Promise<AftekenAntwoord> {
  const sessie = await requireAdmin();
  const context = await presentieVoorIndeling(String(dagId), String(sleutel));
  if (!context) return { ok: false, reden: "verlopen" };
  return tekenAf({
    context,
    sessieId: String(invoer.sessieId),
    deelnemerId: String(invoer.deelnemerId),
    status: leesStatus(invoer.status),
    verwacht: leesStatus(invoer.verwacht),
    via: "beheer",
    profielId: sessie.userId,
  });
}

export async function restBeheerAction(
  dagId: string,
  sleutel: string,
  sessieId: string,
): Promise<{ ok: true; aantal: number } | { ok: false; verlopen?: boolean }> {
  const sessie = await requireAdmin();
  const context = await presentieVoorIndeling(String(dagId), String(sleutel));
  if (!context) return { ok: false, verlopen: true };
  return restAanwezig({ context, sessieId: String(sessieId), via: "beheer", profielId: sessie.userId });
}

export async function verversBeheerAction(dagId: string, sleutel: string): Promise<PresentieIndeling | null> {
  await requireAdmin();
  const context = await presentieVoorIndeling(String(dagId), String(sleutel));
  return context?.indeling ?? null;
}
