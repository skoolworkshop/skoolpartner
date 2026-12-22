import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronDown } from "lucide-react";

import { ActionForm } from "@/components/admin/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { BookingStatusBadge, InvoiceStatusBadge } from "@/components/portal/status-badges";
import { requireAdmin } from "@/lib/auth/session";
import { getOrganizationDetail } from "@/lib/admin/queries";
import {
  getCreditBalanceForAdmin,
  getCreditTransactionsForAdmin,
  listBookingsForSpending,
  listConfirmedParkingForOrganization,
} from "@/lib/tegoed/queries";
import { CREDIT_TYPE_LABELS } from "@/lib/tegoed/regels";
import { formatDate, formatEuroCents, formatPoints, formatShortDate } from "@/lib/format";
import { pointsToCents } from "@/lib/loyalty/calc";
import { getSettings } from "@/lib/settings";
import { OrgLogo } from "@/components/portal/org-logo";
import { AanvraagGoedkeuren } from "@/components/admin/aanvraag-goedkeuren";
import { CjpAanvraagBeheren } from "@/components/admin/cjp-aanvraag-beheren";
import { leesDetails } from "@/lib/organizations/uitnodiging-gegevens";
import { CjpFinancieel } from "@/components/admin/cjp-financieel";
import { GebruikerBeheer, type BeheerProfiel } from "@/components/admin/gebruiker-beheer";
import type { RegistrationDetails } from "@/lib/types/database";

import {
  clearOrganizationLogoAction,
  fetchOrganizationLogoAction,
  setCjpNumberAction,
  uploadOrganizationLogoAction,
  linkMoneybirdContactAction,
  unlinkMoneybirdContactAction,
  addOrganizationDomainAction,
  deleteOrganizationAction,
  inviteMemberAction,
  setOrganizationDetailsAction,
  manualAdjustmentAction,
  spendCjpCreditAction,
  correctCjpCreditAction,
} from "../../actions";

export const metadata: Metadata = { title: "Organisatie" };

interface MemberRow {
  id: string;
  user_id: string;
  role: string;
  status: string;
  source: string;
  created_at: string;
  requested_details: RegistrationDetails | null;
  profiles: BeheerProfiel | null;
}

const LID_STATUS: Record<string, { label: string; tone: "success" | "warning" | "neutral" }> = {
  active: { label: "Actief", tone: "success" },
  pending: { label: "Wacht op goedkeuring", tone: "warning" },
  rejected: { label: "Afgewezen", tone: "neutral" },
  removed: { label: "Verwijderd", tone: "neutral" },
};

/** Een getal met een woord eronder, voor de strook bovenaan. */
function Blok({ label, waarde }: { label: string; waarde: string }) {
  return (
    <div>
      <div className="text-[20px] font-bold leading-tight tabular-nums">{waarde}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  );
}

/** De tabbladen. Staat in het adres, zodat verversen op hetzelfde blijft. */
const TABBLADEN = [
  { sleutel: "overzicht", label: "Overzicht" },
  { sleutel: "skoolpoints", label: "SkoolPoints" },
  { sleutel: "cjp", label: "CJP-tegoed" },
  { sleutel: "gebruikers", label: "Gebruikers en contact" },
  { sleutel: "gegevens", label: "Gegevens" },
] as const;
type Tabblad = (typeof TABBLADEN)[number]["sleutel"];

function leesTabblad(waarde: string | undefined): Tabblad {
  return TABBLADEN.some((item) => item.sleutel === waarde) ? (waarde as Tabblad) : "overzicht";
}

export default async function OrganizationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await requireAdmin();
  const { id } = await params;
  const tab = leesTabblad((await searchParams).tab);
  const detail = await getOrganizationDetail(id);
  if (!detail) notFound();

  const [settings, tegoed, tegoedMutaties, boekingenVoorTegoed, bijgeschreven] = await Promise.all([
    getSettings(),
    getCreditBalanceForAdmin(id),
    getCreditTransactionsForAdmin(id, 25),
    listBookingsForSpending(id),
    listConfirmedParkingForOrganization(id),
  ]);
  const members = detail.members as unknown as MemberRow[];
  const mbContacten = detail.moneybirdContacts as unknown as {
    external_id: string;
    external_label: string | null;
  }[];
  // Eén saldo per locatie. De weergave geeft per organisatie één rij terug.
  const saldo = detail.balances[0] ?? null;
  const actieveLeden = members.filter((member) => member.status === "active").length;
  const wachtend = members.filter((member) => member.status === "pending").length;

  return (
    <>
      <Link
        href="/admin/organisaties"
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"
      >
        <ArrowLeft aria-hidden className="size-4" />
        Terug naar organisaties
      </Link>

      <div className="mb-1 flex items-center gap-3">
        <OrgLogo
          name={detail.organization.name}
          logoUrl={detail.organization.logo_url}
          size={40}
          className="border border-line-soft"
        />
        <h1 className="text-[30px]">{detail.organization.name}</h1>
      </div>
      <p className="mb-6 text-[15px] text-muted">
        {detail.organization.city ?? "—"} · {detail.organization.kind} ·{" "}
        {detail.organization.skoolpartner_enrolled_at
          ? `SkoolPartner sinds ${formatShortDate(detail.organization.skoolpartner_enrolled_at)}`
          : "neemt nog niet deel aan SkoolPartner"}
      </p>


      {/* In één oogopslag. */}
      <div className="mb-5 grid grid-cols-2 gap-3 rounded-card border border-line-soft bg-white px-5 py-4 shadow-card sm:grid-cols-5">
        <Blok label="SkoolPoints" waarde={saldo ? formatPoints(saldo.available_points) : "–"} />
        <Blok label="CJP-tegoed" waarde={formatEuroCents(tegoed.available_cents)} />
        <Blok label={actieveLeden === 1 ? "gebruiker" : "gebruikers"} waarde={String(actieveLeden)} />
        <Blok label={detail.bookings.length === 1 ? "boeking" : "boekingen"} waarde={String(detail.bookings.length)} />
        <Blok label={detail.invoices.length === 1 ? "factuur" : "facturen"} waarde={String(detail.invoices.length)} />
      </div>

      {/* De tabbladen. Gewone links, dus het werkt ook zonder javascript. */}
      <nav aria-label="Onderdelen van deze organisatie" className="mb-4 overflow-x-auto">
        <ul className="flex min-w-max gap-1 rounded-pill bg-surface-3 p-1">
          {TABBLADEN.map((item) => {
            const actief = item.sleutel === tab;
            return (
              <li key={item.sleutel}>
                <Link
                  href={`?tab=${item.sleutel}`}
                  scroll={false}
                  aria-current={actief ? "page" : undefined}
                  className={`inline-flex min-h-10 items-center rounded-pill px-4 text-sm font-semibold whitespace-nowrap ${
                    actief ? "bg-ink text-white" : "text-muted hover:bg-white hover:text-ink"
                  }`}
                >
                  {item.label}
                  {/* Wie wacht op goedkeuring, zie je al aan het tabblad. */}
                  {item.sleutel === "gebruikers" && wachtend > 0 ? (
                    <span className="ml-1.5 rounded-pill bg-accent px-1.5 text-xs text-ink tabular-nums">{wachtend}</span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* ===================== Overzicht ===================== */}
      {tab === "overzicht" ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader title="Boekingen" />
            <ul className="divide-y divide-line-soft">
              {detail.bookings.map((booking) => (
                <li key={booking.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{booking.workshop_name}</span>
                    <span className="block text-sm text-muted">
                      {formatShortDate(booking.scheduled_date)} · {booking.workshop_count} ×{" "}
                      {booking.minutes_per_workshop} min
                    </span>
                  </span>
                  <BookingStatusBadge status={booking.status} />
                </li>
              ))}
              {detail.bookings.length === 0 ? (
                <li className="px-5 py-4 text-sm text-muted">Nog geen boekingen.</li>
              ) : null}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Facturen" />
            <ul className="divide-y divide-line-soft">
              {detail.invoices.map((invoice) => (
                <li key={invoice.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {invoice.invoice_number ?? "(concept)"}
                    </span>
                    <span className="block text-sm text-muted">
                      {formatShortDate(invoice.invoice_date)} ·{" "}
                      {formatEuroCents(invoice.total_incl_cents)}
                    </span>
                  </span>
                  <InvoiceStatusBadge state={invoice.state} />
                </li>
              ))}
              {detail.invoices.length === 0 ? (
                <li className="px-5 py-4 text-sm text-muted">Nog geen facturen.</li>
              ) : null}
            </ul>
          </Card>
        </div>
      ) : null}

      {/* ===================== SkoolPoints ===================== */}
      {tab === "skoolpoints" ? (
        <div className="max-w-3xl">
          <Card>
            <CardHeader title="SkoolPoints" />
            <CardBody>
              {saldo ? (
                <div className="rounded-card border border-line-soft p-4">
                  <p className="font-semibold">Totaal van deze locatie</p>
                  <p className="text-sm text-muted">
                    De persoonlijke saldi van de docenten en het gezamenlijke schoolsaldo samen.
                  </p>
                  <dl className="mt-3 grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
                    <div><dt className="text-sm text-muted">Beschikbaar</dt><dd className="font-display text-2xl">{formatPoints(saldo.available_points)}</dd><dd className="text-sm text-muted">{formatEuroCents(pointsToCents(saldo.available_points, settings.point_value_cents_per_100))}</dd></div>
                    <div><dt className="text-sm text-muted">In behandeling</dt><dd className="font-display text-xl text-muted">{formatPoints(saldo.pending_points)}</dd></div>
                    <div><dt className="text-sm text-muted">Gereserveerd</dt><dd className="font-display text-xl text-muted">{formatPoints(saldo.reserved_points)}</dd></div>
                    <div><dt className="text-sm text-muted">Totaal gespaard</dt><dd className="font-display text-xl text-muted">{formatPoints(saldo.lifetime_earned_points)}</dd></div>
                  </dl>
                </div>
              ) : (
                <p className="text-sm text-muted">
                  Deze organisatie heeft nog geen SkoolPartner-account. Dat wordt automatisch
                  aangemaakt zodra je het eerste lidmaatschap goedkeurt.
                </p>
              )}

              {saldo ? (
                <div className="mt-5 overflow-x-auto">
                  <p className="mb-2 font-semibold">Per saldo</p>
                  <table className="w-full min-w-[520px] text-sm">
                    <thead>
                      <tr className="border-b border-line-soft text-left text-muted">
                        <th className="py-2 pr-3 font-medium">Saldo</th>
                        <th className="py-2 pr-3 text-right font-medium">Beschikbaar</th>
                        <th className="py-2 pr-3 text-right font-medium">In behandeling</th>
                        <th className="py-2 pr-3 text-right font-medium">Gereserveerd</th>
                        <th className="py-2 text-right font-medium">Totaal gespaard</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-soft">
                      {[...detail.ownerBalances]
                        .sort((a, b) => (a.user_id === null ? -1 : b.user_id === null ? 1 : b.available_points - a.available_points))
                        .map((eigenaar) => (
                          <tr key={eigenaar.user_id ?? "school"}>
                            <td className="py-2 pr-3">
                              {eigenaar.user_id === null ? (
                                <span className="font-semibold">Gezamenlijk schoolsaldo</span>
                              ) : (
                                <span>
                                  {eigenaar.profiel?.full_name ?? eigenaar.profiel?.email ?? "Verwijderd account"}
                                  {members.some((member) => member.user_id === eigenaar.user_id && member.status === "active")
                                    ? null
                                    : <span className="text-muted"> · vertrokken</span>}
                                </span>
                              )}
                            </td>
                            <td className="py-2 pr-3 text-right font-display tabular-nums">{formatPoints(eigenaar.available_points)}</td>
                            <td className="py-2 pr-3 text-right tabular-nums text-muted">{formatPoints(eigenaar.pending_points)}</td>
                            <td className="py-2 pr-3 text-right tabular-nums text-muted">{formatPoints(eigenaar.reserved_points)}</td>
                            <td className="py-2 text-right tabular-nums text-muted">{formatPoints(eigenaar.lifetime_earned_points)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              <details className="group mt-5 border-t border-line-soft pt-4">
                <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold [&::-webkit-details-marker]:hidden">
                  Handmatige correctie
                  <ChevronDown aria-hidden className="size-4 text-muted transition-transform group-open:rotate-180" />
                </summary>
                <div className="mt-3">
                <ActionForm action={manualAdjustmentAction} submitLabel="Correctie vastleggen">
                  <input type="hidden" name="organization_id" value={detail.organization.id} />
                  <Field
                    label="Op welk saldo"
                    htmlFor="user_id"
                    hint="Kies een docent voor zijn persoonlijke saldo. Zonder docent gaat de correctie op het gezamenlijke schoolsaldo."
                  >
                    <Select id="user_id" name="user_id" defaultValue="">
                      <option value="">Gezamenlijk schoolsaldo</option>
                      {members.filter((member) => member.status === "active").map((member) => (
                        <option key={member.user_id} value={member.user_id}>
                          {member.profiles?.full_name ?? member.profiles?.email}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Punten (mag negatief)" htmlFor="points" required>
                      <Input id="points" name="points" type="number" step={1} required />
                    </Field>
                    <Field label="Omschrijving" htmlFor="description">
                      <Input id="description" name="description" placeholder="Correctie boeking maart" />
                    </Field>
                  </div>
                  <Field label="Reden" htmlFor="reason" required hint="Wordt vastgelegd in het audit log.">
                    <Input id="reason" name="reason" required minLength={3} />
                  </Field>
                </ActionForm>
                </div>
              </details>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {/* ===================== CJP-tegoed ===================== */}
      {tab === "cjp" ? (
        <div>
          {/*
            CJP-tegoed staat bewust in een eigen kaartje naast SkoolPoints. Het
            is geld, geen punten, en die twee moeten in het beheer nooit door
            elkaar gaan lopen.
          */}
          <Card id="cjp-tegoed" className="scroll-mt-4">
            <CardHeader
              title="CJP-tegoed"
              description="Een bedrag in euro's dat deze organisatie bij ons heeft geparkeerd. Los van SkoolPoints en zonder vervaldatum."
              action={
                <Link href="/admin/cjp-tegoed" className="text-sm underline underline-offset-4">
                  Alle CJP-tegoed
                </Link>
              }
            />
            {/* Breed in twee kolommen: links wat er staat, rechts afboeken. */}
            <CardBody className="grid gap-x-8 gap-y-5 lg:grid-cols-2">
              <div className="min-w-0 space-y-5">
              <dl className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-3">
                <div>
                  <dt className="text-sm text-muted">Beschikbaar</dt>
                  <dd className="font-display text-2xl">{formatEuroCents(tegoed.available_cents)}</dd>
                </div>
                <div>
                  <dt className="text-sm text-muted">Geparkeerd</dt>
                  <dd className="font-display text-xl text-muted">
                    {formatEuroCents(tegoed.added_cents)}
                  </dd>
                </div>
                <div>
                  <dt className="text-sm text-muted">Gebruikt</dt>
                  <dd className="font-display text-xl text-muted">
                    {formatEuroCents(tegoed.spent_cents)}
                  </dd>
                </div>
              </dl>

              {/* Wat er is bijgeschreven, met de gegevens van toen. */}
              {bijgeschreven.length > 0 ? (
                <div className="space-y-3 border-t border-line-soft pt-5">
                  <h3 className="text-base font-semibold">Bijgeschreven</h3>
                  {bijgeschreven.map((rij) => (
                    <div key={rij.id} className="rounded-card border border-line-soft px-4 py-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-display text-lg">{formatEuroCents(rij.amount_cents)}</span>
                        <span className="text-sm text-muted">
                          {formatShortDate(rij.decided_at ?? rij.updated_at)}
                          {rij.beslisser?.email ? ` door ${rij.beslisser.email}` : ""}
                        </span>
                      </div>
                      <dl className="mt-2 grid gap-y-1 text-sm">
                        <div className="flex flex-wrap gap-x-2">
                          <dt className="text-muted">Hoe</dt>
                          <dd className="font-medium">
                            {rij.source === "beheer" ? "Door Skool Workshop ingevoerd" : "Via het klantportaal"}
                          </dd>
                        </div>
                        <div className="flex flex-wrap gap-x-2">
                          <dt className="text-muted">Schooljaar</dt>
                          <dd className="font-medium">{rij.school_year}</dd>
                        </div>
                        {rij.purpose ? (
                          <div className="flex flex-wrap gap-x-2">
                            <dt className="text-muted">Waarvoor</dt>
                            <dd className="min-w-0 break-words font-medium">{rij.purpose}</dd>
                          </div>
                        ) : null}
                        <div className="flex flex-wrap gap-x-2">
                          <dt className="text-muted">CJP-schoolnummer</dt>
                          <dd className="font-medium">{rij.cjp_school_number}</dd>
                        </div>
                        {/* Alleen nog voor de historie: sinds december 2026 geen bonus meer. */}
                        {rij.bonus_transaction_id ? (
                          <div className="flex flex-wrap gap-x-2">
                            <dt className="text-muted">Bonuspunten (oude regeling)</dt>
                            <dd className="font-medium">toegekend</dd>
                          </div>
                        ) : null}
                        <div className="flex flex-wrap gap-x-2">
                          <dt className="text-muted">Budgethouder</dt>
                          <dd className="font-medium">{rij.holder_name}</dd>
                        </div>
                        <div className="flex flex-wrap gap-x-2">
                          <dt className="text-muted">E-mail</dt>
                          <dd className="min-w-0 break-words font-medium">{rij.holder_email}</dd>
                        </div>
                        {rij.holder_phone ? (
                          <div className="flex flex-wrap gap-x-2">
                            <dt className="text-muted">Telefoon</dt>
                            <dd className="font-medium">{rij.holder_phone}</dd>
                          </div>
                        ) : null}
                      </dl>
                      {rij.internal_note ? (
                        <p className="mt-2 text-sm text-muted">Interne notitie: {rij.internal_note}</p>
                      ) : null}
                      {rij.decision_note ? (
                        <p className="mt-1 text-sm text-muted">Notitie: {rij.decision_note}</p>
                      ) : null}
                      <div className="mt-3 space-y-3">
                        <CjpFinancieel aanvraag={rij} />
                        <CjpAanvraagBeheren aanvraag={rij} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
              </div>

              <div className="min-w-0 space-y-5 lg:border-l lg:border-line-soft lg:pl-8">
              {/*
                Afboeken op een workshop. Er staat geen minimum of maximum in
                het formulier; alleen meer afboeken dan er staat weigert de
                database, zodat het tegoed nooit onder nul komt.
              */}
              {tegoed.available_cents > 0 ? (
                <div>
                  <h3 className="mb-3 text-base font-semibold">Afboeken</h3>
                  <ActionForm action={spendCjpCreditAction} submitLabel="Afboeken">
                    <input type="hidden" name="organization_id" value={id} />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Bedrag" htmlFor="cjp-bedrag" required>
                        <Input id="cjp-bedrag" name="amount" inputMode="decimal" placeholder="250,00" required />
                      </Field>
                      <Field label="Boeking" htmlFor="cjp-boeking">
                        <Select id="cjp-boeking" name="booking_id">
                          <option value="">Geen boeking</option>
                          {boekingenVoorTegoed.map((boeking) => (
                            <option key={boeking.id} value={boeking.id}>
                              {boeking.workshop_name}
                              {boeking.scheduled_date ? `, ${formatDate(boeking.scheduled_date)}` : ""}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Moneybird-factuurnummer" htmlFor="cjp-factuur">
                        <Input id="cjp-factuur" name="invoice_number" placeholder="2026-0044" />
                      </Field>
                      <Field label="Notitie" htmlFor="cjp-notitie">
                        <Input id="cjp-notitie" name="note" />
                      </Field>
                    </div>
                  </ActionForm>
                </div>
              ) : null}

              {/*
                Correctie: plus of min, altijd met reden. De sleutel maakt
                dat dubbel versturen nooit dubbel boekt.
              */}
              <details className="group rounded-card border border-line-soft px-4 py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-base font-semibold">
                  Correctie
                  <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
                </summary>
                <div className="pt-3">
                  <p className="mb-3 text-sm text-muted">
                    Een correctie komt als nieuwe regel in het grootboek, met jouw naam en de reden. Bestaande regels
                    blijven staan. Het saldo kan nooit onder nul.
                  </p>
                  <ActionForm action={correctCjpCreditAction} submitLabel="Correctie boeken">
                    <input type="hidden" name="organization_id" value={id} />
                    <input type="hidden" name="sleutel" value={crypto.randomUUID()} />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Soort" htmlFor="cjp-correctie-richting" required>
                        <Select id="cjp-correctie-richting" name="richting" defaultValue="erbij">
                          <option value="erbij">Erbij</option>
                          <option value="eraf">Eraf</option>
                        </Select>
                      </Field>
                      <Field label="Bedrag" htmlFor="cjp-correctie-bedrag" required>
                        <Input id="cjp-correctie-bedrag" name="amount" inputMode="decimal" placeholder="25,00" required />
                      </Field>
                      <Field label="Reden" htmlFor="cjp-correctie-reden" required className="sm:col-span-2">
                        <Input id="cjp-correctie-reden" name="reden" minLength={3} maxLength={1000} required />
                      </Field>
                    </div>
                  </ActionForm>
                </div>
              </details>

              {tegoedMutaties.length > 0 ? (
                <ul className="divide-y divide-line-soft border-t border-line-soft">
                  {tegoedMutaties.slice(0, 8).map((mutatie) => (
                    <li key={mutatie.id} className="flex items-start justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">
                          {CREDIT_TYPE_LABELS[mutatie.type] ?? mutatie.type}
                          {mutatie.bookings ? ` · ${mutatie.bookings.workshop_name}` : ""}
                        </span>
                        <span className="block text-sm text-muted">
                          {formatShortDate(mutatie.occurred_at)}
                          {mutatie.invoice_number ? ` · factuur ${mutatie.invoice_number}` : ""}
                          {mutatie.note ? ` · ${mutatie.note}` : ""}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 font-display text-lg ${
                          mutatie.amount_cents > 0 ? "text-success" : "text-muted"
                        }`}
                      >
                        {mutatie.amount_cents > 0 ? "+" : "−"}
                        {formatEuroCents(Math.abs(mutatie.amount_cents))}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">
                  Deze organisatie heeft nog geen tegoed geparkeerd.
                </p>
              )}
              {tegoedMutaties.length > 0 ? (
                <Link
                  href={`/admin/organisaties/${id}/cjp-historie`}
                  className="inline-block text-sm font-semibold underline underline-offset-4"
                >
                  Volledige historie en terugboeken
                </Link>
              ) : null}
              </div>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {/* ===================== Gebruikers en contact ===================== */}
      {tab === "gebruikers" ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader title="Gebruikers" />
            <ul className="divide-y divide-line-soft">
              {members.map((member) =>
                member.status === "pending" ? (
                  <AanvraagGoedkeuren
                    key={member.id}
                    row={{
                      id: member.id,
                      created_at: member.created_at,
                      source: member.source,
                      requested_details: member.requested_details,
                      profiles: member.profiles,
                    }}
                  />
                ) : (
                  <li key={member.id} className="space-y-3 px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {member.profiles?.full_name ?? member.profiles?.email}
                        </span>
                        <span className="block break-all text-sm text-muted">{member.profiles?.email}</span>
                      </span>
                      <Badge tone={LID_STATUS[member.status]?.tone ?? "neutral"}>
                        {LID_STATUS[member.status]?.label ?? member.status}
                      </Badge>
                    </div>
                    {member.profiles ? (
                      <GebruikerBeheer
                        profiel={member.profiles}
                        eigenId={session.userId}
                        kanPortaalOpenen={member.status === "active"}
                        organisatie={{
                          id: detail.organization.id,
                          name: detail.organization.name,
                          enigeGebruiker: !members.some(
                            (ander) =>
                              ander.id !== member.id && (ander.status === "active" || ander.status === "pending"),
                          ),
                        }}
                      />
                    ) : null}
                  </li>
                )
              )}
              {detail.openUitnodigingen.map((uitnodiging) => {
                const verlopen = new Date(uitnodiging.expires_at) < new Date();
                const gegevens = leesDetails(uitnodiging.details);
                const naam = [gegevens.firstName, gegevens.lastName].filter(Boolean).join(" ");
                return (
                  <li key={uitnodiging.id} className="px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{naam || uitnodiging.email}</span>
                        <span className="block break-all text-sm text-muted">{uitnodiging.email}</span>
                        <span className="block text-sm text-muted">
                          Uitgenodigd op {formatShortDate(uitnodiging.created_at)}
                          {verlopen
                            ? ` · link verlopen op ${formatShortDate(uitnodiging.expires_at)}. Nodig opnieuw uit.`
                            : ` · link geldig tot ${formatShortDate(uitnodiging.expires_at)}`}
                        </span>
                      </span>
                      <Badge tone={verlopen ? "neutral" : "warning"}>
                        {verlopen ? "Uitnodiging verlopen" : "Nog niet geactiveerd"}
                      </Badge>
                    </div>
                  </li>
                );
              })}
              {members.length === 0 && detail.openUitnodigingen.length === 0 ? (
                <li className="px-5 py-4 text-sm text-muted">Nog geen gebruikers gekoppeld.</li>
              ) : null}
            </ul>
            <CardBody className="border-t border-line-soft">
              <p className="mb-3 text-sm font-semibold">Gebruiker uitnodigen</p>
              <ActionForm action={inviteMemberAction} submitLabel="Uitnodiging aanmaken">
                <input type="hidden" name="organization_id" value={detail.organization.id} />
                <Field label="E-mailadres" htmlFor="invite-email" required>
                  <Input id="invite-email" name="email" type="email" required />
                </Field>
                <p className="text-sm text-muted">
                  Vul je hieronder ook naam, functie en telefoon in, dan activeert de gebruiker zijn account met één
                  klik. Wat we al van dit e-mailadres weten, nemen we automatisch over; alleen wat dan nog ontbreekt,
                  vult hij zelf aan. Het adres van de school vraagt het systeem niet.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Voornaam" htmlFor="invite-voornaam">
                    <Input id="invite-voornaam" name="first_name" autoComplete="off" />
                  </Field>
                  <Field label="Achternaam" htmlFor="invite-achternaam">
                    <Input id="invite-achternaam" name="last_name" autoComplete="off" />
                  </Field>
                  <Field label="Functie" htmlFor="invite-functie">
                    <Input id="invite-functie" name="job_title" autoComplete="off" />
                  </Field>
                  <Field label="Telefoonnummer" htmlFor="invite-telefoon">
                    <Input id="invite-telefoon" name="phone" type="tel" autoComplete="off" />
                  </Field>
                </div>
              </ActionForm>

            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Geverifieerde contactpersonen" description="Hiermee koppelt het systeem boekingsbevestigingen aan deze school." />
            <ul className="divide-y divide-line-soft">
              {detail.contacts.map((contact) => (
                <li key={contact.id} className="flex items-center justify-between px-5 py-3">
                  <span className="truncate text-sm">{contact.email}</span>
                  <Badge tone={contact.is_verified ? "success" : "neutral"}>
                    {contact.is_verified ? "Geverifieerd" : "Niet actief"}
                  </Badge>
                </li>
              ))}
              {detail.contacts.length === 0 ? (
                <li className="px-5 py-4 text-sm text-muted">Nog geen contactpersonen.</li>
              ) : null}
            </ul>
          </Card>

          <Card>
            <CardHeader
              title="Domeinen"
              description="Alleen geverifieerde, niet-publieke domeinen worden gebruikt om boekingen en gebruikers te herkennen."
            />
            <ul className="divide-y divide-line-soft">
              {detail.domains.map((domain) => (
                <li key={domain.id} className="flex items-center justify-between px-5 py-3">
                  <span className="font-mono text-sm">{domain.domain}</span>
                  <Badge tone={domain.is_verified ? "success" : "warning"}>
                    {domain.is_verified ? "Geverifieerd" : "Niet geverifieerd"}
                  </Badge>
                </li>
              ))}
              {detail.domains.length === 0 ? (
                <li className="px-5 py-4 text-sm text-muted">Nog geen domeinen.</li>
              ) : null}
            </ul>
            <CardBody className="border-t border-line-soft">
              <ActionForm action={addOrganizationDomainAction} submitLabel="Domein toevoegen" inline>
                <input type="hidden" name="organization_id" value={detail.organization.id} />
                <Field label="Domein" htmlFor="domain" className="min-w-56 flex-1">
                  <Input id="domain" name="domain" placeholder="goudsewaarden.nl" required />
                </Field>
              </ActionForm>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {/* ===================== Gegevens ===================== */}
      {tab === "gegevens" ? (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="Organisatiegegevens"
                description="Naam, adres, logo en CJP-schoolnummer horen bij de organisatie. Alle medewerkers zien hetzelfde."
              />
              <CardBody className="space-y-5">
                <ActionForm action={setOrganizationDetailsAction} submitLabel="Gegevens opslaan" variant="secondary">
                  <input type="hidden" name="organization_id" value={detail.organization.id} />
                  <p className="text-sm text-muted">
                    Dit vullen wij zelf in, en hier herstel je ook een typfout in de naam. Een klant hoeft het adres
                    bij het activeren van zijn account niet op te geven.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Naam" htmlFor="org-naam" className="col-span-2" required>
                      <Input key={`n-${detail.organization.name}`} id="org-naam" name="name" autoComplete="off" defaultValue={detail.organization.name} required />
                    </Field>
                    <Field label="Soort" htmlFor="org-soort" className="col-span-2" showOptional={false}>
                      <Select key={`k-${detail.organization.kind}`} id="org-soort" name="kind" defaultValue={detail.organization.kind}>
                        <option value="school">School</option>
                        <option value="bedrijf">Bedrijf</option>
                        <option value="vereniging">Vereniging</option>
                        <option value="gemeente">Gemeente</option>
                        <option value="overig">Overig</option>
                      </Select>
                    </Field>
                    <Field label="Straat" htmlFor="org-straat" className="col-span-2">
                      <Input key={`s-${detail.organization.street ?? ""}`} id="org-straat" name="street" autoComplete="off" defaultValue={detail.organization.street ?? ""} />
                    </Field>
                    <Field label="Huisnummer" htmlFor="org-huisnummer">
                      <Input key={`h-${detail.organization.house_number ?? ""}`} id="org-huisnummer" name="house_number" inputMode="numeric" autoComplete="off" defaultValue={detail.organization.house_number ?? ""} />
                    </Field>
                    <Field label="Toevoeging" htmlFor="org-toevoeging">
                      <Input key={`t-${detail.organization.house_number_addition ?? ""}`} id="org-toevoeging" name="house_number_addition" autoComplete="off" defaultValue={detail.organization.house_number_addition ?? ""} />
                    </Field>
                    <Field label="Postcode" htmlFor="org-postcode">
                      <Input key={`p-${detail.organization.postal_code ?? ""}`} id="org-postcode" name="postal_code" autoComplete="off" defaultValue={detail.organization.postal_code ?? ""} />
                    </Field>
                    <Field label="Plaats" htmlFor="org-plaats">
                      <Input key={`c-${detail.organization.city ?? ""}`} id="org-plaats" name="city" autoComplete="off" defaultValue={detail.organization.city ?? ""} />
                    </Field>
                    <Field label="Telefoonnummer" htmlFor="org-telefoon">
                      <Input key={`f-${detail.organization.phone ?? ""}`} id="org-telefoon" name="phone" type="tel" autoComplete="off" defaultValue={detail.organization.phone ?? ""} />
                    </Field>
                    <Field label="E-mailadres" htmlFor="org-email">
                      <Input key={`e-${detail.organization.contact_email ?? ""}`} id="org-email" name="contact_email" type="email" autoComplete="off" defaultValue={detail.organization.contact_email ?? ""} />
                    </Field>
                    <Field label="Website" htmlFor="org-website" className="col-span-2" hint="Vul je de website in, dan halen we bij opslaan het logo en, waar het nog leeg is, adres, telefoon en e-mail van de site.">
                      <Input key={`w-${detail.organization.website ?? ""}`} id="org-website" name="website" autoComplete="off" placeholder="school.nl" defaultValue={detail.organization.website ?? ""} />
                    </Field>
                  </div>
                </ActionForm>

                <div className="flex flex-wrap items-center gap-4 border-t border-line-soft pt-5">
                  <OrgLogo
                    name={detail.organization.name}
                    logoUrl={detail.organization.logo_url}
                    size={56}
                    className="border border-line-soft"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">Logo</p>
                    <p className="text-sm text-muted">
                      {detail.organization.logo_url
                        ? detail.organization.logo_source === "handmatig"
                          ? "Handmatig ingesteld. Wordt nooit automatisch overschreven."
                          : "Automatisch gevonden op de website van deze organisatie."
                        : "Nog geen logo. In de zijbalk staat het standaardicoon."}
                      {detail.organization.logo_checked_at
                        ? ` Laatst gezocht op ${formatShortDate(detail.organization.logo_checked_at)}.`
                        : ""}
                    </p>
                  </div>
                </div>

                <ActionForm action={uploadOrganizationLogoAction} submitLabel="Logo uploaden">
                  <input type="hidden" name="organization_id" value={detail.organization.id} />
                  <Field
                    label="Zelf een logo kiezen"
                    htmlFor="admin-logo"
                    hint="PNG, JPG of WEBP, maximaal 2 MB."
                  >
                    <input
                      id="admin-logo"
                      name="logo"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-pill file:border-0 file:bg-ink file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white"
                    />
                  </Field>
                </ActionForm>

                <div className="flex flex-wrap gap-3">
                  <ActionForm action={fetchOrganizationLogoAction} submitLabel="Logo ophalen" inline>
                    <input type="hidden" name="organization_id" value={detail.organization.id} />
                  </ActionForm>

                  {detail.organization.logo_url ? (
                    <ActionForm
                      action={clearOrganizationLogoAction}
                      submitLabel="Logo verwijderen"
                      variant="secondary"
                      inline
                    >
                      <input type="hidden" name="organization_id" value={detail.organization.id} />
                    </ActionForm>
                  ) : null}
                </div>

                <div className="border-t border-line-soft pt-5">
                  <ActionForm action={setCjpNumberAction} submitLabel="CJP opslaan">
                    <input type="hidden" name="organization_id" value={detail.organization.id} />
                    <p className="mb-2 text-sm">
                      Heeft CJP-schoolnummer:{" "}
                      <strong>
                        {detail.organization.has_cjp === true
                          ? "Ja"
                          : detail.organization.has_cjp === false
                            ? "Nee"
                            : "Onbekend"}
                      </strong>
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="CJP-schoolnummer" htmlFor="cjp">
                        <Input
                          id="cjp"
                          name="cjp_school_number"
                          defaultValue={detail.organization.cjp_school_number ?? ""}
                          placeholder="Niet ingevuld"
                        />
                      </Field>
                      <Field label="Heeft de school een nummer?" htmlFor="has-cjp">
                        <Select
                          id="has-cjp"
                          name="has_cjp"
                          defaultValue={
                            detail.organization.has_cjp === true
                              ? "ja"
                              : detail.organization.has_cjp === false
                                ? "nee"
                                : "onbekend"
                          }
                        >
                          <option value="ja">Ja</option>
                          <option value="nee">Nee</option>
                          <option value="onbekend">Onbekend</option>
                        </Select>
                      </Field>
                    </div>
                  </ActionForm>
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Moneybird"
                description="Facturen worden automatisch herkend op het e-mailadres en de naam van de contactpersoon, de schoolnaam en het adres. Lukt dat niet, bijvoorbeeld bij een stichting die alles via één factuuradres laat lopen, koppel dan hier het Moneybird-contact."
              />
              {mbContacten.length > 0 ? (
                <ul className="divide-y divide-line-soft">
                  {mbContacten.map((rij) => (
                    <li
                      key={rij.external_id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {rij.external_label ?? "Moneybird-contact"}
                        </span>
                        <span className="block font-mono text-sm text-muted">{rij.external_id}</span>
                      </span>
                      <ActionForm
                        action={unlinkMoneybirdContactAction}
                        submitLabel="Ontkoppelen"
                        variant="secondary"
                        inline
                      >
                        <input type="hidden" name="organization_id" value={detail.organization.id} />
                        <input type="hidden" name="external_id" value={rij.external_id} />
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-5 py-4 text-sm text-muted">
                  Geen vaste koppeling. Facturen van dit schooljaar komen binnen zodra ze zeker bij
                  deze locatie horen. In Moneybird zelf verandert er niets.
                </p>
              )}
              <CardBody className="border-t border-line-soft">
                <ActionForm action={linkMoneybirdContactAction} submitLabel="Koppelen">
                  <input type="hidden" name="organization_id" value={detail.organization.id} />
                  <Field
                    label="Moneybird-contact"
                    htmlFor="mb-contact"
                    hint="Vul het contact-ID in, of zoek op naam. Bij meerdere treffers krijg je de lijst terug."
                  >
                    <Input id="mb-contact" name="moneybird_contact" placeholder="De Goudse Waarden" />
                  </Field>
                </ActionForm>
              </CardBody>
            </Card>
          </div>

          {/* Bewust dichtgeklapt: dit is onomkeerbaar. */}
          <details className="group rounded-card border border-danger/40 bg-white shadow-card">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-sm font-semibold text-danger [&::-webkit-details-marker]:hidden">
              Organisatie definitief verwijderen
              <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className="border-t border-danger/20">
              <CardHeader
                title="Organisatie definitief verwijderen"
                description="Onomkeerbaar. Alles van deze organisatie verdwijnt uit de database: boekingen, facturen, factuurregels, SkoolPoints, inwisselverzoeken, reviews, berichten, resultaten en inschrijfdagen met hun leerlingen, inclusief de bestanden in de opslag. Ook de gebruikers van deze organisatie en de geschiedenis in het logboek worden verwijderd. Hoort een gebruiker ook bij een andere school, dan houdt hij zijn account."
              />
              <CardBody className="space-y-4">
                <Alert tone="warning" title="Denk aan je administratieplicht">
                  Facturen moet je zeven jaar bewaren. Zorg dat de administratie in Moneybird op orde
                  is voordat je dit doet, want deze kopieën in SkoolPartner zijn daarna weg.
                </Alert>

                <ActionForm
                  action={deleteOrganizationAction}
                  submitLabel="Definitief verwijderen"
                  variant="danger"
                >
                  <input type="hidden" name="organization_id" value={detail.organization.id} />
                  <input type="hidden" name="verwacht" value={detail.organization.name} />
                  <Field
                    label={`Typ ter bevestiging de naam over: ${detail.organization.name}`}
                    htmlFor="bevestig-organisatie"
                    showOptional={false}
                  >
                    <Input
                      id="bevestig-organisatie"
                      name="bevestiging"
                      autoComplete="off"
                      placeholder={detail.organization.name}
                    />
                  </Field>
                </ActionForm>
              </CardBody>
            </div>
          </details>
        </div>
      ) : null}
    </>
  );
}
