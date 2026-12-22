import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Gift,
  HelpCircle,
  ScanSearch,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import { StatusBadge } from "@/components/admin/inschrijving-badges";
import { DatumBlok, Kerncijfer, Kerncijfers } from "@/components/ui/stijl";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { requireAdmin } from "@/lib/auth/session";
import { hasServiceRole, serverEnv } from "@/lib/env";
import { getAdminOverview, getKomendeWorkshops } from "@/lib/admin/queries";
import { formatDateTime, formatEuroCents } from "@/lib/format";
import { daysUntil, greetingForTime } from "@/lib/greeting";
import { getInschrijfdagen } from "@/lib/inschrijving/dagen";
import { getSyncStates } from "@/lib/integrations/sync-state";
import { standVanProcessen } from "@/lib/processen/bewaking";
import { voornaam } from "@/lib/mail/aanhef";
import type { IntegrationSyncStateRow } from "@/lib/types/database";

export const metadata: Metadata = { title: "Beheer" };

/**
 * Het beheerdashboard.
 *
 * Eerst wat er nu aandacht nodig heeft, daarna wat eraan komt, en onderaan de
 * totalen. Alles hier is echte data; staat er niets open, dan zegt het
 * dashboard dat ook gewoon.
 */

/** Een regel in "Actie nodig". Alleen getoond als er echt iets openstaat. */
interface Actie {
  label: string;
  aantal: number;
  href: string;
  icon: LucideIcon;
}

function ActieRegel({ actie }: { actie: Actie }) {
  const Icon = actie.icon;
  return (
    <li>
      <Link
        href={actie.href}
        className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-accent-wash"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-pill bg-accent-wash text-accent-strong group-hover:bg-white">
          <Icon aria-hidden className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1 font-semibold">{actie.label}</span>
        <span className="rounded-pill bg-accent px-2.5 py-0.5 text-sm font-bold tabular-nums text-ink">
          {actie.aantal}
        </span>
        <ArrowRight
          aria-hidden
          className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink motion-reduce:transition-none"
        />
      </Link>
    </li>
  );
}

type Gezondheid = "goed" | "verouderd" | "fout";

/** Hoe staat een koppeling ervoor? Meer dan anderhalve dag niet bijgewerkt is verouderd. */
function gezondheidVan(staat: IntegrationSyncStateRow | undefined): Gezondheid {
  if (!staat) return "verouderd";
  if (staat.status === "error") return "fout";
  if (!staat.last_success_at) return "verouderd";
  const uren = (Date.now() - new Date(staat.last_success_at).getTime()) / 3_600_000;
  return uren > 36 ? "verouderd" : "goed";
}

const STIP: Record<Gezondheid, string> = {
  goed: "bg-success",
  verouderd: "bg-accent",
  fout: "bg-danger",
};

function KoppelingRegel({ naam, staat }: { naam: string; staat: IntegrationSyncStateRow | undefined }) {
  const gezondheid = gezondheidVan(staat);
  return (
    <li className="flex items-center gap-3 px-5 py-3">
      <span aria-hidden className={`size-2.5 shrink-0 rounded-pill ${STIP[gezondheid]}`} />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{naam}</span>
        <span className="block text-sm text-muted">
          {staat?.last_success_at ? `Bijgewerkt ${formatDateTime(staat.last_success_at)}` : "Nog nooit bijgewerkt"}
        </span>
      </span>
      <span className="text-sm font-semibold">
        {gezondheid === "goed" ? "In orde" : gezondheid === "fout" ? "Fout" : "Verouderd"}
      </span>
    </li>
  );
}

const VERWIJDERD: Record<string, string> = {
  organisatie: "De organisatie is definitief verwijderd, met haar gebruikers en al haar gegevens.",
  gebruiker: "De gebruiker is definitief verwijderd. De organisatie en haar gegevens zijn bewaard.",
  beide: "De gebruiker en de organisatie zijn definitief verwijderd, met al hun gegevens.",
};

export default async function AdminHome({
  searchParams,
}: {
  searchParams: Promise<{ verwijderd?: string; behouden?: string }>;
}) {
  const sessie = await requireAdmin();
  const { verwijderd, behouden } = await searchParams;
  const verwijderMelding = verwijderd ? VERWIJDERD[verwijderd] : undefined;
  const aantalBehouden = Number(behouden) || 0;

  if (!hasServiceRole()) {
    return (
      <Alert tone="warning" title="SUPABASE_SERVICE_ROLE_KEY ontbreekt">
        Zonder deze sleutel kan de beheeromgeving geen gegevens ophalen. Voeg hem toe aan je
        environment variables (zie README) en herstart de applicatie.
      </Alert>
    );
  }

  const [overview, workshops, dagen, staten, processen] = await Promise.all([
    getAdminOverview(),
    getKomendeWorkshops(5),
    getInschrijfdagen(),
    getSyncStates() as Promise<IntegrationSyncStateRow[]>,
    standVanProcessen(),
  ]);
  const processenMisgegaan = processen.filter(
    (proces) => proces.oordeel === "mislukt" || proces.oordeel === "gemist",
  );

  const acties: Actie[] = [
    { label: "Bevestigingen om te controleren", aantal: overview.reviewQueue, href: "/admin/boekingen?filter=review", icon: ScanSearch },
    { label: "Boekingen met een vraagteken", aantal: overview.bookingsNeedingReview, href: "/admin/boekingen?filter=review", icon: HelpCircle },
    { label: "Nieuwe gebruikers om goed te keuren", aantal: overview.pendingMembers, href: "/admin/organisaties", icon: UserPlus },
    { label: "Inwisselverzoeken", aantal: overview.openRedemptions, href: "/admin/inwisselen", icon: Gift },
    { label: "CJP-aanvragen", aantal: overview.openCjpRequests, href: "/admin/cjp-tegoed", icon: Wallet },
  ].filter((actie) => actie.aantal > 0);

  const lopendeDagen = dagen
    .filter((dag) => dag.status === "concept" || dag.status === "open")
    .sort((a, b) => a.datum.localeCompare(b.datum))
    .slice(0, 4);

  const naam = voornaam(sessie.profile?.full_name ?? null);
  const vandaag = new Date().toLocaleDateString("nl-NL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Europe/Amsterdam",
  });

  const gmail = staten.find((staat) => staat.integration === "gmail");
  const moneybird = staten.find((staat) => staat.integration === "moneybird");

  return (
    <>
      <header className="mb-6">
        <p className="eyebrow">{vandaag}</p>
        <h1 className="text-[30px]">
          {greetingForTime()}
          {naam ? ` ${naam}` : ""}
        </h1>
        <p className="text-[15px] text-muted">
          {acties.length === 0
            ? "Er staat niets op je te wachten."
            : `Er ${acties.length === 1 ? "staat 1 onderdeel" : `staan ${acties.length} onderdelen`} op je te wachten.`}
        </p>
      </header>

      {verwijderMelding ? (
        <Alert tone="success" className="mb-5">
          {verwijderMelding}
          {aantalBehouden > 0
            ? ` ${aantalBehouden === 1 ? "1 gebruiker hoorde" : `${aantalBehouden} gebruikers hoorden`} ook bij een andere school en ${aantalBehouden === 1 ? "heeft zijn" : "hebben hun"} account gehouden.`
            : ""}
        </Alert>
      ) : null}

      {!serverEnv.cronSecret ? (
        <Alert tone="danger" title="De automatische taken draaien niet" className="mb-5">
          Boekingen en facturen worden niet vanzelf opgehaald. Kijk bij{" "}
          <Link href="/admin/integraties" className="font-semibold underline underline-offset-4">
            Integraties
          </Link>{" "}
          wat er nodig is.
        </Alert>
      ) : null}

      {serverEnv.cronSecret && processenMisgegaan.length > 0 ? (
        <Alert tone="danger" title="Een automatische taak is niet goed gegaan" className="mb-5">
          {processenMisgegaan.map((proces) => proces.naam).join(", ")}{" "}
          {processenMisgegaan.length === 1 ? "is" : "zijn"} mislukt of niet op tijd gedraaid. Kijk bij{" "}
          <Link href="/admin/integraties" className="font-semibold underline underline-offset-4">
            Integraties
          </Link>{" "}
          wat er aan de hand is.
        </Alert>
      ) : null}

      <div className="mb-5 grid gap-5 lg:grid-cols-3">
        {/* Wat er nu aandacht nodig heeft. */}
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title="Actie nodig" />
          {acties.length > 0 ? (
            <ul className="divide-y divide-line-soft border-t border-line-soft">
              {acties.map((actie) => (
                <ActieRegel key={actie.label} actie={actie} />
              ))}
            </ul>
          ) : (
            <div className="flex items-center gap-4 border-t border-line-soft px-5 py-6">
              <span className="grid size-11 shrink-0 place-items-center rounded-pill bg-success-wash text-success">
                <CheckCircle2 aria-hidden className="size-6" />
              </span>
              <div>
                <p className="font-semibold">Alles is bijgewerkt</p>
                <p className="text-sm text-muted">
                  Geen bevestigingen, gebruikers, inwisselverzoeken of CJP-aanvragen die op je wachten.
                </p>
              </div>
            </div>
          )}
        </Card>

        {/* Of de koppelingen nog bijblijven. */}
        <Card className="overflow-hidden">
          <CardHeader
            title="Koppelingen"
            action={
              <Link href="/admin/integraties" className="text-sm font-semibold underline underline-offset-4">
                Integraties
              </Link>
            }
          />
          <ul className="divide-y divide-line-soft border-t border-line-soft">
            <KoppelingRegel naam="Gmail, boekingen" staat={gmail} />
            <KoppelingRegel naam="Moneybird, facturen" staat={moneybird} />
          </ul>
        </Card>
      </div>

      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        {/* De eerstvolgende workshops. */}
        <Card className="overflow-hidden">
          <CardHeader
            title="Komende workshops"
            action={
              <Link href="/admin/boekingen" className="text-sm font-semibold underline underline-offset-4">
                Alle boekingen
              </Link>
            }
          />
          {workshops.length > 0 ? (
            <ul className="divide-y divide-line-soft border-t border-line-soft">
              {workshops.map((workshop) => {
                const over = daysUntil(workshop.scheduled_date);
                return (
                  <li key={workshop.id} className="flex items-center gap-4 px-5 py-3">
                    <DatumBlok datum={workshop.scheduled_date} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{workshop.workshop_name}</span>
                      <span className="block truncate text-sm text-muted">
                        {workshop.organizations?.name ?? "Onbekende school"}
                      </span>
                    </span>
                    {over !== null ? (
                      <span className="shrink-0 text-sm text-muted">
                        {over === 0 ? "vandaag" : over === 1 ? "morgen" : `over ${over} dagen`}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <LeegBlok icon={CalendarDays} tekst="Er staan nog geen bevestigde workshops gepland." />
          )}
        </Card>

        {/* Inschrijfdagen die nog lopen. */}
        <Card className="overflow-hidden">
          <CardHeader
            title="Inschrijfdagen"
            action={
              <Link href="/admin/inschrijvingen" className="text-sm font-semibold underline underline-offset-4">
                Alle dagen
              </Link>
            }
          />
          {lopendeDagen.length > 0 ? (
            <ul className="divide-y divide-line-soft border-t border-line-soft">
              {lopendeDagen.map((dag) => (
                <li key={dag.id}>
                  <Link
                    href={`/admin/inschrijvingen/${dag.id}`}
                    className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-surface-2"
                  >
                    <DatumBlok datum={dag.datum} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{dag.organisatieNaam}</span>
                      <span className="block truncate text-sm text-muted">
                        {dag.naam} · {dag.aantalDeelnemers} {dag.audience === "school" ? "leerlingen" : "deelnemers"}
                      </span>
                    </span>
                    <StatusBadge status={dag.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <LeegBlok icon={ClipboardList} tekst="Er lopen geen inschrijfdagen." />
          )}
        </Card>
      </div>

      <h2 className="mb-3 text-[22px]">Alle klanten</h2>
      <Kerncijfers>
        <Kerncijfer label="Organisaties" waarde={String(overview.organizations)} href="/admin/organisaties" icon={Building2} />
        <Kerncijfer label="Gebruikers" waarde={String(overview.users)} href="/admin/organisaties" icon={Users} />
        <Kerncijfer label="Boekingen" waarde={String(overview.bookings)} href="/admin/boekingen" icon={CalendarDays} />
        <Kerncijfer
          label="Geparkeerd CJP-tegoed"
          waarde={formatEuroCents(overview.cjpCreditCents)}
          href="/admin/cjp-tegoed"
          icon={Wallet}
        />
      </Kerncijfers>
    </>
  );
}

function LeegBlok({ icon: Icon, tekst }: { icon: LucideIcon; tekst: string }) {
  return (
    <div className="flex items-center gap-3 border-t border-line-soft px-5 py-6 text-sm text-muted">
      <Icon aria-hidden className="size-5 shrink-0" />
      {tekst}
    </div>
  );
}
