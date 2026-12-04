import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { requireAdmin } from "@/lib/auth/session";
import {
  getLijstGegevens,
  getOntbrekend,
  getToegangen,
  getVerzendingen,
  getVoorgesteldeOntvanger,
} from "@/lib/inschrijving/afronden";
import { getInschrijfdag } from "@/lib/inschrijving/dagen";
import { cellenVan, klassenLijsten } from "@/lib/inschrijving/lijsten";
import type { KlasInhoud } from "@/components/admin/klas-popup";
import { resolveSiteUrl } from "@/lib/site-url";
import { linksVoorDag } from "@/lib/inschrijving/aanwezigheid";
import { presentieIndelingen } from "@/lib/inschrijving/presentie";
import { presentieLinkBeheerAction } from "../actions";
import { DagScherm, leesTabblad } from "./dag-scherm";

export const metadata: Metadata = { title: "Inschrijfdag" };

export default async function InschrijfdagPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const sessie = await requireAdmin();
  const { id } = await params;
  const { tab } = await searchParams;

  const [detail, ontbrekend, toegangen, verzendingen, ontvanger, lijstGegevens] = await Promise.all([
    getInschrijfdag(id),
    getOntbrekend(id),
    getToegangen(id),
    getVerzendingen(id),
    getVoorgesteldeOntvanger(id),
    getLijstGegevens(id),
  ]);

  if (!detail || !ontbrekend) notFound();

  const site = await resolveSiteUrl();
  const inschrijflink = `${site}/inschrijven/${detail.dag.slug}`;

  // De digitale presentielinks, alleen als dat tabblad open staat.
  let presentie = null;
  if (leesTabblad(tab) === "aanwezigheid" && lijstGegevens) {
    const indelingen = presentieIndelingen(lijstGegevens);
    const links = await linksVoorDag({ dagId: id, datum: detail.dag.event_date, indelingen, doorId: sessie.userId });
    presentie = {
      indelingen,
      links: Object.fromEntries(
        Object.entries(links).map(([sleutel, link]) => [
          sleutel,
          { url: link.pad ? `${site}${link.pad}` : null, verlooptOp: link.verlooptOp },
        ]),
      ),
      linkBeheer: presentieLinkBeheerAction.bind(null, id),
    };
  }

  // Per klas wie erin zit en wat ze per ronde hebben, voor de pop-up. Zonder pauzes.
  const perKlas: Record<string, KlasInhoud> = {};
  if (lijstGegevens) {
    for (const lijst of klassenLijsten(lijstGegevens)) {
      const echte = lijst.rondes.map((ronde, index) => ({ ronde, index })).filter(({ ronde }) => !ronde.pauze);
      perKlas[lijst.klas] = {
        rondes: echte.map(({ ronde }) => ronde.label),
        tijden: echte.map(({ ronde }) => ronde.tijd),
        leerlingen: lijst.regels.map((regel) => {
          const cellen = cellenVan(regel);
          return {
            naam: regel.naam,
            vrijgesteld: regel.vrijgesteld,
            perRonde: echte.map(({ index }) => regel.perRonde[index]),
            cellen: echte.map(({ index }) => cellen[index]),
          };
        }),
      };
    }
  }

  return (
    <DagScherm
      detail={detail}
      extra={{ inschrijflink, ontbrekend, ontvanger, toegangen, verzendingen, perKlas, presentie }}
      tab={leesTabblad(tab)}
    />
  );
}
