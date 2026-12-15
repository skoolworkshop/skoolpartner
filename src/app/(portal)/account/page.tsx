import type { Metadata } from "next";

import { OrgLogo } from "@/components/portal/org-logo";
import { PageHeader } from "@/components/portal/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Tabbladen } from "@/components/ui/tabbladen";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { requireMember } from "@/lib/auth/session";
import { checkProfile, missingLabel } from "@/lib/account";
import { formatPhone } from "@/lib/phone";
import { getOrganizationDetails } from "@/lib/portal/queries";
import { getSettings } from "@/lib/settings";
import { LeaveOrganizationForm, ProfileForm } from "./account-forms";
import { OrganisatieGegevens } from "./organisatie-form";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const session = await requireMember();
  const settings = await getSettings();

  const organisatie = await getOrganizationDetails(session.activeOrganizationId);

  // Het inlogadres uit Supabase Auth is leidend, niet het veld in profiles.
  const status = checkProfile({
    full_name: session.profile?.full_name ?? null,
    phone: session.profile?.phone ?? null,
    email: session.email,
  });

  return (
    <>
      <PageHeader
        backHref="/dashboard"
        backLabel="Terug naar dashboard"
        eyebrow="Je gegevens"
        title="Account"
        description="Je gegevens en je koppeling met de organisatie."
      />

      {!status.complete ? (
        <Alert tone="warning" title="Maak je account compleet" className="mb-5">
          Wij missen nog {missingLabel(status.missing)}. Je naam en telefoonnummer vul je hieronder
          zelf aan. Ook je inlogadres kun je veilig hieronder wijzigen; het nieuwe adres moet eerst
          via e-mail worden bevestigd.
        </Alert>
      ) : null}

      {/* Drie tabbladen, zodat niemand door één lange pagina hoeft te scrollen. */}
      <Tabbladen
        label="Account"
        tabs={[
          {
            sleutel: "gegevens",
            label: "Je gegevens",
            inhoud: (
              <div className="max-w-2xl">
        <Card>
          <CardHeader title="Je gegevens" />
          <CardBody>
            <ProfileForm
              firstName={session.profile?.first_name ?? (session.profile?.full_name?.split(" ")[0] ?? "")}
              lastName={session.profile?.last_name ?? (session.profile?.full_name?.split(" ").slice(1).join(" ") ?? "")}
              phone={formatPhone(session.profile?.phone)}
              jobTitle={session.profile?.job_title ?? ""}
              email={session.email}
            />
          </CardBody>
        </Card>
              </div>
            ),
          },
          {
            sleutel: "organisatie",
            label: "Organisatie",
            inhoud: (
              <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader
              title="Organisatiegegevens"
              description="De schoolgegevens zijn gedeeld. Je CJP-nummer hieronder is persoonlijk en wordt niet met collega's samengevoegd."
            />
            <CardBody>
              <OrganisatieGegevens
                organizationName={organisatie.name}
                street={organisatie.street}
                houseNumber={organisatie.house_number}
                houseNumberAddition={organisatie.house_number_addition}
                postalCode={organisatie.postal_code}
                city={organisatie.city}
                organizationPhone={formatPhone(organisatie.phone)}
                logoUrl={organisatie.logo_url}
                logoSource={organisatie.logo_source}
                website={organisatie.website}
                cjpNumber={session.profile?.cjp_school_number ?? organisatie.cjp_school_number}
                hasCjp={session.profile?.has_cjp ?? organisatie.has_cjp}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Je organisaties" />
            <ul className="divide-y divide-line-soft">
              {session.memberships.map((membership) => (
                <li
                  key={membership.organization.id}
                  className="flex items-center justify-between gap-3 px-5 py-3.5"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <OrgLogo
                      name={membership.organization.name}
                      logoUrl={membership.organization.logo_url}
                      size={22}
                    />
                    <span className="truncate font-semibold">{membership.organization.name}</span>
                  </span>
                  {membership.organization.id === session.activeOrganizationId ? (
                    <Badge tone="accent">Actief</Badge>
                  ) : null}
                </li>
              ))}
              {session.pendingMemberships.map((pending) => (
                <li
                  key={pending.organizationId}
                  className="flex items-center justify-between gap-3 px-5 py-3.5"
                >
                  <span className="truncate">{pending.organizationName}</span>
                  <Badge tone="warning">In behandeling</Badge>
                </li>
              ))}
            </ul>
          </Card>
              </div>
            ),
          },
          {
            sleutel: "privacy",
            label: "Privacy",
            inhoud: (
              <div className="max-w-2xl">
          <Card>
            <CardHeader
              title="Privacy en gegevens"
              description="SkoolPartner bewaart alleen wat nodig is voor je boekingen, facturen en communicatie."
            />
            <CardBody className="space-y-5 text-sm text-muted">
              <p>
                Wil je weten welke gegevens wij van je vastleggen, of wil je gegevens laten
                verwijderen? Mail dan naar{" "}
                <a
                  className="font-semibold text-ink underline underline-offset-4"
                  href={`mailto:${settings.support_email}`}
                >
                  {settings.support_email}
                </a>
                . Je SkoolPoints en facturen horen bij je organisatie en blijven daar bewaard,
                ook als je persoonlijke account wordt verwijderd.
              </p>

              <div className="border-t border-line-soft pt-5">
                <LeaveOrganizationForm
                  organizationId={session.activeOrganizationId}
                  organizationName={session.activeMembership.organization.name}
                />
              </div>
            </CardBody>
          </Card>
              </div>
            ),
          },
        ]}
      />
    </>
  );
}
