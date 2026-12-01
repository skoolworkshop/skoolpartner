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
import { klassenLijsten } from "@/lib/inschrijving/lijsten";
import type { KlasInhoud } from "@/components/admin/klas-popup";
import { resolveSiteUrl } from "@/lib/site-url";
import { DagScherm, leesTabblad } from "./dag-scherm";

export const metadata: Metadata = { title: "Inschrijfdag" };

export default async function InschrijfdagPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  await requireAdmin();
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

  const inschrijflink = `${await resolveSiteUrl()}/inschrijven/${detail.dag.slug}`;

  // Per klas wie erin zit en wat ze per ronde hebben, voor de pop-up. Zonder pauzes.
  const perKlas: Record<string, KlasInhoud> = {};
  if (lijstGegevens) {
    for (const lijst of klassenLijsten(lijstGegevens)) {
      const echte = lijst.rondes.map((ronde, index) => ({ ronde, index })).filter(({ ronde }) => !ronde.pauze);
      perKlas[lijst.klas] = {
        rondes: echte.map(({ ronde }) => ronde.label),
        leerlingen: lijst.regels.map((regel) => ({
          naam: regel.naam,
          vrijgesteld: regel.vrijgesteld,
          perRonde: echte.map(({ index }) => regel.perRonde[index]),
        })),
      };
    }
  }

  return (
    <DagScherm
      detail={detail}
      extra={{ inschrijflink, ontbrekend, ontvanger, toegangen, verzendingen, perKlas }}
      tab={leesTabblad(tab)}
    />
  );
}
