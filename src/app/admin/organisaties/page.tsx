import type { Metadata } from "next";
import Link from "next/link";
import { BeheerKop } from "@/components/ui/stijl";

import { ActionForm } from "@/components/admin/action-form";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { requireAdmin } from "@/lib/auth/session";
import {
  listAccountsZonderOrganisatie,
  listOrganizations,
  listPendingMembers,
  listUnverifiedOrganizations,
} from "@/lib/admin/queries";
import { AanvraagGoedkeuren, type AanvraagRij } from "@/components/admin/aanvraag-goedkeuren";
import { GebruikerBeheer } from "@/components/admin/gebruiker-beheer";
import { formatShortDate } from "@/lib/format";
import { createOrganizationAction, verifyOrganizationAction } from "../actions";

export const metadata: Metadata = { title: "Organisaties" };

export default async function AdminOrganizationsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; verwijderd?: string }>;
}) {
  const session = await requireAdmin();
  const { q, verwijderd } = await searchParams;
  const [organizations, unverified, aanvragen, zonderOrganisatie] = await Promise.all([
    listOrganizations(q),
    listUnverifiedOrganizations(),
    listPendingMembers(),
    listAccountsZonderOrganisatie(),
  ]);

  return (
    <>
      <BeheerKop bovenregel="Klantportaal" titel="Organisaties" />

      {verwijderd ? (
        <Alert tone="success" className="mb-5">
          De gebruiker en de organisatie zijn definitief verwijderd.
        </Alert>
      ) : null}

      {/* Gebruikers die toegang vragen. Daarna staan ze bij hun organisatie. */}
      {aanvragen.length > 0 ? (
        <Card className="mb-5 border-accent/40">
          <CardHeader
            title={aanvragen.length === 1 ? "1 gebruiker wacht op goedkeuring" : `${aanvragen.length} gebruikers wachten op goedkeuring`}
            description="Een gebruiker krijgt pas toegang tot een organisatie als jij de koppeling goedkeurt."
          />
          <ul className="divide-y divide-line-soft">
            {(aanvragen as unknown as AanvraagRij[]).map((row) => (
              <AanvraagGoedkeuren key={row.id} row={row} />
            ))}
          </ul>
        </Card>
      ) : null}

      {unverified.length > 0 ? (
        <Card className="mb-5 border-accent/40">
          <CardHeader
            title={`${unverified.length} nieuw aangemeld`}
            description="Deze scholen hebben zich zelf aangemeld. Koppel ze aan je dossier en zet ze daarna op gecontroleerd. Tot die tijd zien ze een lege omgeving met de melding dat je ermee bezig bent."
          />
          <ul className="divide-y divide-line-soft">
            {unverified.map((organization) => (
              <li
                key={organization.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
              >
                <span className="min-w-0">
                  <Link
                    href={`/admin/organisaties/${organization.id}`}
                    className="block truncate font-semibold underline underline-offset-4"
                  >
                    {organization.name}
                  </Link>
                  <span className="block text-sm text-muted">
                    {organization.city ?? "geen plaats opgegeven"} ·{" "}
                    {organization.contact_email ?? "geen contactadres"} · aangemeld{" "}
                    {formatShortDate(organization.created_at)}
                  </span>
                </span>
                <ActionForm
                  action={verifyOrganizationAction}
                  submitLabel="Gecontroleerd"
                  variant="secondary"
                  inline
                >
                  <input type="hidden" name="organization_id" value={organization.id} />
                </ActionForm>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="mb-5">
        <CardHeader
          title="Schoollocatie toevoegen"
          description="Voor een school die zich niet zelf aanmeldt. Elke locatie is een eigen organisatie met een eigen puntensaldo: geef twee locaties van hetzelfde bestuur dus elk een eigen naam."
        />
        <CardBody>
          <ActionForm action={createOrganizationAction} submitLabel="Locatie toevoegen">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Naam van de locatie" htmlFor="org-name" required>
                <Input
                  id="org-name"
                  name="name"
                  required
                  minLength={2}
                  placeholder="Stichting Zuidwest, locatie Noord"
                />
              </Field>
              <Field label="Plaats" htmlFor="org-city">
                <Input id="org-city" name="city" placeholder="Gouda" />
              </Field>
            </div>
          </ActionForm>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={`${organizations.length} organisaties`}
          description="De locaties die je zelf hebt toegevoegd en de scholen die zich zelf hebben aangemeld."
          action={
            <form className="flex gap-2">
              <label htmlFor="q" className="sr-only">
                Zoeken
              </label>
              <Input id="q" name="q" defaultValue={q ?? ""} placeholder="Zoek op naam" />
            </form>
          }
        />
        <ul className="divide-y divide-line-soft">
          {organizations.map((organization) => (
            <li key={organization.id}>
              <Link
                href={`/admin/organisaties/${organization.id}`}
                className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-surface-2"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold">
                    {organization.name}
                    {organization.verified_at === null ? (
                      <Badge tone="warning" className="ml-2">
                        Nieuw
                      </Badge>
                    ) : null}
                  </span>
                  <span className="block text-sm text-muted">
                    {organization.city ?? "—"} · {organization.kind}
                  </span>
                </span>
                <span className="shrink-0 text-sm text-muted">
                  {organization.skoolpartner_enrolled_at
                    ? `SkoolPartner sinds ${formatShortDate(organization.skoolpartner_enrolled_at)}`
                    : "Geen SkoolPartner"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>

      {zonderOrganisatie.length > 0 ? (
        <Card className="mt-5">
          <CardHeader
            title="Accounts zonder organisatie"
            description="Bijvoorbeeld na een afgewezen aanvraag. Hier kun je ze nog beheren of verwijderen."
          />
          <ul className="divide-y divide-line-soft">
            {zonderOrganisatie.map((profiel) => (
              <li key={profiel.id} className="space-y-3 px-5 py-4">
                <span className="block min-w-0">
                  <span className="block truncate font-medium">{profiel.full_name ?? profiel.email}</span>
                  <span className="block break-all text-sm text-muted">
                    {profiel.email} · sinds {formatShortDate(profiel.created_at)}
                  </span>
                </span>
                <GebruikerBeheer profiel={profiel} eigenId={session.userId} kanPortaalOpenen={false} />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}
