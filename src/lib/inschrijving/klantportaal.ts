import "server-only";

import { createServiceSupabase } from "@/lib/supabase/server";
import { getLijstGegevens } from "@/lib/inschrijving/afronden";
import { bewaartTot } from "@/lib/inschrijving/bewaartermijn";
import type { LijstGegevens } from "@/lib/inschrijving/lijsten";
import { ZICHTBARE_STATUSSEN, type KlantDag } from "@/lib/inschrijving/voortgang";

export { aantalOpenPlekken, berekenVoortgang, type KlantDag, type Voortgang } from "@/lib/inschrijving/voortgang";

/**
 * De inschrijfdagen van een school, zoals de school ze in het klantportaal ziet.
 *
 * ALLEEN ALS DE SCHOOL ER GEBRUIK VAN MAAKT
 *
 *   Een school zonder inschrijfdag ziet in het portaal niets van dit onderdeel:
 *   geen menu-item, geen lege pagina. Pas zodra Skool Workshop een dag voor
 *   deze locatie openzet, komt hij erbij. Een dag die nog op concept staat is
 *   werk in uitvoering van Skool Workshop en blijft onzichtbaar.
 *
 * ALTIJD VAN DE EIGEN LOCATIE
 *
 *   De leerlinggegevens staan achter de service-sleutel; een klant kan ze niet
 *   zelf uit de database halen. Elke functie hieronder krijgt daarom de
 *   organisatie uit de sessie mee en kijkt zelf of de dag daarbij hoort. Wie
 *   het nummer van een dag van een andere school intypt, krijgt niets.
 *
 * ALLEEN KIJKEN
 *
 *   Wat de school hier ziet is hetzelfde als de online inzage: wie er
 *   meedoet, wat ze kozen, en de lijsten om te downloaden. Inschrijfcodes
 *   staan er niet bij, en er valt niets te wijzigen.
 */

/** Doet deze locatie mee met het inschrijfsysteem? Bepaalt of het menu-item er staat. */
export async function heeftInschrijfdagen(organizationId: string): Promise<boolean> {
  const supabase = createServiceSupabase();
  const { count } = await supabase
    .from("enrollment_events")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .in("status", [...ZICHTBARE_STATUSSEN]);
  return (count ?? 0) > 0;
}

/** Alle zichtbare dagen van deze locatie, de nieuwste bovenaan. */
export async function getKlantDagen(organizationId: string): Promise<KlantDag[]> {
  const supabase = createServiceSupabase();
  const { data } = await supabase
    .from("enrollment_events")
    .select("id, name, event_date, location, status, purge_after, closes_at")
    .eq("organization_id", organizationId)
    .in("status", [...ZICHTBARE_STATUSSEN])
    .order("event_date", { ascending: false });

  return (data ?? []).map((dag) => ({
    id: dag.id,
    naam: dag.name,
    datum: dag.event_date,
    locatie: dag.location,
    status: dag.status as KlantDag["status"],
    bewaarTot: bewaartTot(dag),
    sluitOp: dag.closes_at,
  }));
}

/**
 * Eén dag, maar alleen als hij bij deze locatie hoort en zichtbaar is.
 * Anders null, en dan toont de pagina een 404.
 */
export async function getKlantDag(
  organizationId: string,
  dagId: string,
): Promise<{ dag: KlantDag; gegevens: LijstGegevens } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(dagId)) return null;

  const dagen = await getKlantDagen(organizationId);
  const dag = dagen.find((kandidaat) => kandidaat.id === dagId);
  if (!dag) return null;

  const gegevens = await getLijstGegevens(dag.id);
  if (!gegevens) return null;

  return { dag, gegevens };
}
