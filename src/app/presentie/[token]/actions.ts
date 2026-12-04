"use server";

import {
  presentieVoorToken,
  restAanwezig,
  tekenAf,
} from "@/lib/inschrijving/aanwezigheid";
import type { Aanwezigheid } from "@/lib/inschrijving/cellen";
import type { PresentieIndeling } from "@/lib/inschrijving/presentie";
import type { AftekenAntwoord } from "@/components/presentie/presentie-lijst";

/**
 * Aftekenen via een presentielink. Geen account: de link is de sleutel.
 * Bij elke aanroep wordt de link opnieuw gecontroleerd. Is hij verlopen of
 * ingetrokken, dan gebeurt er niets en ziet de docent dat op het scherm.
 *
 * Het token komt nooit in een logboek of foutmelding terecht.
 */

function leesStatus(waarde: unknown): Aanwezigheid | null {
  return waarde === "aanwezig" || waarde === "afwezig" ? waarde : null;
}

export async function tekenAfViaLinkAction(
  token: string,
  invoer: { sessieId: string; deelnemerId: string; status: Aanwezigheid | null; verwacht: Aanwezigheid | null },
): Promise<AftekenAntwoord> {
  const context = await presentieVoorToken(String(token));
  if (!context) return { ok: false, reden: "verlopen" };
  return tekenAf({
    context,
    sessieId: String(invoer.sessieId),
    deelnemerId: String(invoer.deelnemerId),
    status: leesStatus(invoer.status),
    verwacht: leesStatus(invoer.verwacht),
    via: "link",
  });
}

export async function restViaLinkAction(
  token: string,
  sessieId: string,
): Promise<{ ok: true; aantal: number } | { ok: false; verlopen?: boolean }> {
  const context = await presentieVoorToken(String(token));
  if (!context) return { ok: false, verlopen: true };
  return restAanwezig({ context, sessieId: String(sessieId), via: "link" });
}

export async function verversViaLinkAction(token: string): Promise<PresentieIndeling | null> {
  const context = await presentieVoorToken(String(token));
  return context?.indeling ?? null;
}
