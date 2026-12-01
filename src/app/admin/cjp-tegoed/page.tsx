import type { Metadata } from "next";
import Link from "next/link";

import { ActionForm } from "@/components/admin/action-form";
import { CjpParkingStatusBadge } from "@/components/portal/status-badges";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { requireAdmin } from "@/lib/auth/session";
import { formatEuroCents, formatPoints, formatShortDate } from "@/lib/format";
import { getSettingsWithServiceRole } from "@/lib/settings";
import { listOrganizationsWithCredit, listParkingRequests } from "@/lib/tegoed/queries";
import { PARKING_STATUS_LABELS, PARKING_STATUS_ORDER } from "@/lib/tegoed/regels";
import { confirmCjpParkingAction, setCjpParkingStatusAction } from "../actions";

export const metadata: Metadata = { title: "CJP-tegoed" };

function Regel({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-2 gap-y-0.5">
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

export default async function AdminCjpPage({
  searchParams,
}: {
  searchParams: Promise<{ bijgeschreven?: string }>;
}) {
  await requireAdmin();
  const { bijgeschreven } = await searchParams;

  const [aanvragen, saldi, settings] = await Promise.all([
    listParkingRequests(),
    listOrganizationsWithCredit(),
    getSettingsWithServiceRole(),
  ]);

  // Bevestigde bedragen staan niet hier maar bij de school zelf: deze pagina
  // laat alleen zien wat er nog te doen is, plus het tegoed per school.
  const perStatus = PARKING_STATUS_ORDER.filter((status) => status !== "confirmed").map((status) => ({
    status,
    rijen: aanvragen.filter((a) => a.status === status),
  }));

  const nieuw = bijgeschreven ? aanvragen.find((a) => a.id === bijgeschreven) : undefined;

  const openstaand = saldi.reduce((som, rij) => som + rij.available_cents, 0);

  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[30px]">CJP-tegoed</h1>
        <ButtonLink href="/admin/cjp-tegoed/nieuw">CJP-tegoed bijschrijven</ButtonLink>
      </div>
      <p className="mb-6 max-w-3xl text-[15px] text-muted">
        Scholen parkeren hier hun resterende CJP-budget als geldtegoed bij Skool Workshop. Dat
        tegoed is een bedrag in euro&apos;s en staat helemaal los van SkoolPoints: het wordt nooit
        omgerekend naar punten. Zodra u een aanvraag bevestigt, wordt het bedrag bijgeschreven
        {settings.cjp_bonus_enabled
          ? ` en krijgt de school eenmalig ${formatPoints(settings.cjp_bonus_points)} SkoolPoints als bonus`
          : ""}
        . Er gaat niets automatisch naar Moneybird.
      </p>

      {nieuw ? (
        <Alert tone="success" title="Tegoed bijgeschreven" className="mb-6">
          {formatEuroCents(nieuw.amount_cents)} staat nu bij{" "}
          <Link
            href={`/admin/organisaties/${nieuw.organization_id}#cjp-tegoed`}
            className="font-semibold underline underline-offset-4"
          >
            {nieuw.organizations?.name ?? nieuw.school_name}
          </Link>
          . Daar zie je de gegevens en boek je af.
        </Alert>
      ) : null}

      {/* Wat staat er in totaal */}
      <div className="mb-7 grid gap-4 sm:grid-cols-3">
        <Card>
          <CardBody>
            <p className="text-sm text-muted">Openstaand tegoed</p>
            <p className="mt-0.5 font-display text-2xl">{formatEuroCents(openstaand)}</p>
            <p className="text-sm text-muted">Bij {saldi.length} organisaties</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="text-sm text-muted">Te behandelen</p>
            <p className="mt-0.5 font-display text-2xl">
              {aanvragen.filter((a) => a.status === "requested" || a.status === "in_review").length}
            </p>
            <p className="text-sm text-muted">Aangevraagd of in behandeling</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="text-sm text-muted">Bonus</p>
            <p className="mt-0.5 font-display text-2xl">
              {settings.cjp_bonus_enabled ? formatPoints(settings.cjp_bonus_points) : "Uit"}
            </p>
            <p className="text-sm text-muted">
              {settings.cjp_bonus_enabled
                ? `Eenmalig per organisatie, vanaf ${formatEuroCents(settings.cjp_bonus_minimum_amount_cents)}`
                : "Staat uit bij de instellingen"}
            </p>
          </CardBody>
        </Card>
      </div>

      {/* Aanvragen per status */}
      {perStatus.map(({ status, rijen }) =>
        rijen.length === 0 ? null : (
          <section key={status} className="mb-8">
            <h2 className="mb-3 text-[22px]">
              {PARKING_STATUS_LABELS[status]} ({rijen.length})
            </h2>

            <div className="space-y-4">
              {rijen.map((aanvraag) => {
                const afgerond = aanvraag.status === "confirmed" || aanvraag.status === "rejected";
                return (
                  <Card key={aanvraag.id}>
                    <CardHeader
                      title={`${formatEuroCents(aanvraag.amount_cents)} · ${aanvraag.organizations?.name ?? aanvraag.school_name}`}
                      description={`${
                        aanvraag.source === "beheer" ? "Namens de school aangemaakt" : "Aangevraagd via het klantportaal"
                      } op ${formatShortDate(aanvraag.created_at)}${
                        aanvraag.requested_by_email ? ` door ${aanvraag.requested_by_email}` : ""
                      }`}
                      action={<CjpParkingStatusBadge status={aanvraag.status} />}
                    />

                    <div className="space-y-4 px-5 py-4">
                      {/*
                        Deze gegevens zijn de momentopname van het moment van
                        aanvragen. Verandert de contactpersoon later, dan blijft
                        hier staan wie het destijds was.
                      */}
                      <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                        <Regel label="Organisatie">
                          {aanvraag.organizations ? (
                            <Link
                              href={`/admin/organisaties/${aanvraag.organization_id}`}
                              className="underline underline-offset-4"
                            >
                              {aanvraag.organizations.name}
                            </Link>
                          ) : (
                            "—"
                          )}
                        </Regel>
                        <Regel label="Schoolnaam bij aanvraag">{aanvraag.school_name}</Regel>
                        <Regel label="CJP-schoolnummer">{aanvraag.cjp_school_number}</Regel>
                        <Regel label="Schooljaar">{aanvraag.school_year}</Regel>
                        <Regel label="Budgethouder">{aanvraag.holder_name}</Regel>
                        <Regel label="E-mail">{aanvraag.holder_email}</Regel>
                        <Regel label="Telefoon">
                          {aanvraag.holder_phone ?? (
                            <span className="font-normal text-muted">niet opgegeven</span>
                          )}
                        </Regel>
                        <Regel label="Interne melding">
                          {aanvraag.source === "beheer" ? (
                            <span className="font-normal text-muted">niet nodig, zelf ingevoerd</span>
                          ) : aanvraag.notified_at ? (
                            `verstuurd op ${formatShortDate(aanvraag.notified_at)}`
                          ) : (
                            <span className="font-normal text-muted">niet verstuurd</span>
                          )}
                        </Regel>
                        <Regel label="Bonuspunten">
                          {aanvraag.bonus_transaction_id ? (
                            "toegekend"
                          ) : aanvraag.status === "confirmed" ? (
                            <span className="font-normal text-muted">niet toegekend</span>
                          ) : (
                            <span className="font-normal text-muted">nog niet</span>
                          )}
                        </Regel>
                      </dl>

                      {aanvraag.organizations &&
                      aanvraag.organizations.cjp_school_number &&
                      aanvraag.organizations.cjp_school_number !== aanvraag.cjp_school_number ? (
                        <p className="text-sm text-warning">
                          Let op: bij de organisatie staat CJP-nummer{" "}
                          {aanvraag.organizations.cjp_school_number}, in deze aanvraag staat{" "}
                          {aanvraag.cjp_school_number}. Controleer even welk nummer klopt.
                        </p>
                      ) : null}

                      {aanvraag.internal_note ? (
                        <p className="text-sm text-muted">Interne notitie: {aanvraag.internal_note}</p>
                      ) : null}

                      {aanvraag.decision_note ? (
                        <p className="text-sm text-muted">Notitie beheer: {aanvraag.decision_note}</p>
                      ) : null}

                      {afgerond ? (
                        <p className="text-sm text-muted">
                          {aanvraag.status === "confirmed"
                            ? `Bevestigd op ${formatShortDate(aanvraag.decided_at ?? aanvraag.updated_at)}${
                                aanvraag.beslisser?.email ? ` door ${aanvraag.beslisser.email}` : ""
                              }. Het bedrag staat op het tegoed van deze organisatie.`
                            : `Afgewezen op ${formatShortDate(aanvraag.decided_at ?? aanvraag.updated_at)}${
                                aanvraag.beslisser?.email ? ` door ${aanvraag.beslisser.email}` : ""
                              }. Er is geen tegoed bijgeschreven.`}
                        </p>
                      ) : (
                        <div className="space-y-5 border-t border-line-soft pt-4">
                          {/* Eerst de hoofdactie, daarna pas de rest. */}
                          <ActionForm
                            action={confirmCjpParkingAction}
                            submitLabel="Bevestigen en bijschrijven"
                            variant="primary"
                          >
                            <input type="hidden" name="request_id" value={aanvraag.id} />
                            <Field
                              label="Notitie"
                              htmlFor={`bevestig-${aanvraag.id}`}
                              hint={`Hiermee schrijft u ${formatEuroCents(aanvraag.amount_cents)} bij op het tegoed van deze organisatie.`}
                              className="max-w-xl"
                            >
                              <Input
                                id={`bevestig-${aanvraag.id}`}
                                name="note"
                                placeholder="Bijvoorbeeld: bedrag ontvangen van CJP"
                              />
                            </Field>
                          </ActionForm>

                          <div className="border-t border-line-soft pt-5">
                            <ActionForm action={setCjpParkingStatusAction} submitLabel="Status opslaan">
                              <input type="hidden" name="request_id" value={aanvraag.id} />
                              <div className="flex flex-wrap gap-4">
                                <Field
                                  label="Status"
                                  htmlFor={`status-${aanvraag.id}`}
                                  className="w-48"
                                >
                                  <Select
                                    id={`status-${aanvraag.id}`}
                                    name="status"
                                    defaultValue="in_review"
                                  >
                                    <option value="in_review">In behandeling</option>
                                    <option value="rejected">Afwijzen</option>
                                  </Select>
                                </Field>
                                <Field
                                  label="Toelichting"
                                  htmlFor={`reden-${aanvraag.id}`}
                                  hint="Verplicht bij afwijzen. De klant ziet dit terug."
                                  className="min-w-56 flex-1"
                                >
                                  <Input id={`reden-${aanvraag.id}`} name="note" />
                                </Field>
                              </div>
                            </ActionForm>
                          </div>
                        </div>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          </section>
        )
      )}

      {perStatus.every(({ rijen }) => rijen.length === 0) ? (
        <Card className="mb-8">
          <div className="px-5 py-10 text-center text-muted">Er staat niets te behandelen.</div>
        </Card>
      ) : null}

      {/* Tegoed per school. Afboeken gebeurt bij de school zelf. */}
      <h2 className="mb-3 text-[22px]">Tegoed per school</h2>
      <p className="mb-4 max-w-3xl text-[15px] text-muted">
        Klik op een school om tegoed af te boeken op een workshop.
      </p>

      {saldi.length === 0 ? (
        <Card>
          <div className="px-5 py-10 text-center text-muted">Er staat nog bij geen enkele organisatie tegoed.</div>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-line-soft text-left text-xs uppercase tracking-wide text-muted">
                  <th className="px-5 py-2.5 font-semibold">School</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Geparkeerd</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Gebruikt</th>
                  <th className="px-5 py-2.5 text-right font-semibold">Beschikbaar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft tabular-nums">
                {saldi.map((saldo) => (
                  <tr key={saldo.organization_id} className="hover:bg-surface-2">
                    <td className="px-5 py-3">
                      <Link
                        href={`/admin/organisaties/${saldo.organization_id}#cjp-tegoed`}
                        className="font-semibold underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-strong"
                      >
                        {saldo.name}
                      </Link>
                    </td>
                    <td className="px-3 py-3 text-right text-muted">{formatEuroCents(saldo.added_cents)}</td>
                    <td className="px-3 py-3 text-right text-muted">{formatEuroCents(saldo.spent_cents)}</td>
                    <td className="px-5 py-3 text-right font-semibold">{formatEuroCents(saldo.available_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
