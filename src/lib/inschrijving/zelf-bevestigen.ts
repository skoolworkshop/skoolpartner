import "server-only";

import { integrationMode } from "@/lib/env";
import { GmailClient } from "@/lib/integrations/gmail/client";
import { bevestigingsBericht } from "@/lib/inschrijving/bevestigingen";
import {
  getAanbod,
  getBevestiging,
  leesDeelnemer,
  type AanbodRonde,
  type Bevestiging,
} from "@/lib/inschrijving/publiek";
import { maskeer, type Toegangswijze } from "@/lib/inschrijving/toegang";
import { createServiceSupabase } from "@/lib/supabase/server";

/**
 * De leerling drukt op Bevestigen.
 *
 * WAT ER GEBEURT
 *
 *   De keuzes staan al vast zodra je ze aanklikt: zo houdt niemand anders je
 *   plek bezet terwijl je nog twijfelt. Bevestigen controleert dat je in elke
 *   ronde iets hebt, en stuurt dan je planning naar je mail.
 *
 * NAAR WELK ADRES
 *
 *   Op een dag met schoolmail gaat hij naar het schooladres. Dat adres heeft
 *   de leerling met een cijfercode bewezen, en een ander adres typen kan
 *   daar niet. Op een dag waar je je naam opzoekt, gaat hij naar het adres
 *   dat de leerling zelf heeft ingevuld. Dat bewaren we in contact_email, los
 *   van het adres van de school.
 *
 * NIET VAKER DAN NODIG
 *
 *   Wie twee keer drukt, krijgt geen twee mails: binnen twee minuten gaat er
 *   niets opnieuw de deur uit. Zo kan de knop ook niet gebruikt worden om
 *   iemand te bestoken met post.
 */

const WACHTTIJD_MS = 2 * 60 * 1000;
const MAILVORM = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function geldigMailadres(waarde: string): boolean {
  const schoon = waarde.trim();
  return schoon.length > 0 && schoon.length <= 254 && MAILVORM.test(schoon);
}

/** Hoeveel rondes nog een keuze nodig hebben. */
export function rondesZonderKeuze(aanbod: AanbodRonde[]): number {
  return aanbod.filter(
    (ronde) => !ronde.pauze && ronde.mogelijkheden.length > 0 && !ronde.mogelijkheden.some((optie) => optie.gekozen),
  ).length;
}

export type ZelfBevestigUitkomst =
  | { ok: true; adres: string; mail: "verstuurd" | "al-verstuurd" | "uit"; planning: Bevestiging }
  | { ok: false; reden: "onbekend" | "adres" | "niet-klaar" | "mislukt" };

export async function bevestigZelf(params: {
  dagId: string;
  toegangswijze: Toegangswijze;
  deelnemerId: string;
  claim: string;
  email: string;
}): Promise<ZelfBevestigUitkomst> {
  const deelnemer = await leesDeelnemer({
    dagId: params.dagId,
    deelnemerId: params.deelnemerId,
    claim: params.claim,
  });
  if (!deelnemer) return { ok: false, reden: "onbekend" };

  const supabase = createServiceSupabase();
  const { data: rij } = await supabase
    .from("enrollment_participants")
    .select("email, claim_email, confirmation_sent_at")
    .eq("id", deelnemer.id)
    .maybeSingle();
  const huidig = (rij ?? {}) as {
    email?: string | null;
    claim_email?: string | null;
    confirmation_sent_at?: string | null;
  };

  // Het adres bepalen. Op schoolmail nooit een ingetypt adres.
  let naar: string | null;
  if (params.toegangswijze === "schoolmail") {
    naar = huidig.claim_email ?? huidig.email ?? null;
    if (!naar) return { ok: false, reden: "adres" };
  } else {
    const ingetypt = params.email.trim().toLowerCase();
    if (!geldigMailadres(ingetypt)) return { ok: false, reden: "adres" };
    naar = ingetypt;
  }

  const [bevestiging, aanbod] = await Promise.all([
    getBevestiging({ dagId: params.dagId, deelnemerId: deelnemer.id }),
    getAanbod({ dagId: params.dagId, deelnemerId: deelnemer.id, groepId: deelnemer.groepId }),
  ]);
  if (!bevestiging) return { ok: false, reden: "onbekend" };
  // Elke ronde waarin iets voor deze klas draait, moet een keuze hebben. Een
  // ronde zonder aanbod houdt het bevestigen niet tegen.
  if (rondesZonderKeuze(aanbod) > 0) return { ok: false, reden: "niet-klaar" };

  if (params.toegangswijze !== "schoolmail") {
    const { error } = await supabase
      .from("enrollment_participants")
      .update({ contact_email: naar })
      .eq("id", deelnemer.id);
    if (error) {
      console.error("[inschrijving] adres bewaren mislukt", error.message);
      return { ok: false, reden: "mislukt" };
    }
  }

  const tonen = params.toegangswijze === "schoolmail" ? maskeer(naar) : naar;

  const laatst = huidig.confirmation_sent_at ? new Date(huidig.confirmation_sent_at).getTime() : 0;
  if (Date.now() - laatst < WACHTTIJD_MS) return { ok: true, adres: tonen, mail: "al-verstuurd", planning: bevestiging };

  if (integrationMode("gmail") !== "live") {
    if (process.env.NODE_ENV !== "production") {
      console.info(`[inschrijving] bevestiging (testmodus) voor ${deelnemer.naam} naar ${naar}`);
    }
    return { ok: true, adres: tonen, mail: "uit", planning: bevestiging };
  }

  try {
    const client = await GmailClient.create();
    if (!client) return { ok: true, adres: tonen, mail: "uit", planning: bevestiging };
    await client.sendRaw(await bevestigingsBericht(bevestiging, naar));
  } catch (fout) {
    console.error("[inschrijving] bevestigingsmail mislukt", fout);
    // De inschrijving zelf staat. Alleen de mail is niet weg.
    return { ok: true, adres: tonen, mail: "uit", planning: bevestiging };
  }

  await supabase
    .from("enrollment_participants")
    .update({ confirmation_sent_at: new Date().toISOString() })
    .eq("id", deelnemer.id);

  return { ok: true, adres: tonen, mail: "verstuurd", planning: bevestiging };
}
