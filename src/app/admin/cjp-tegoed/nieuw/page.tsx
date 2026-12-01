import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { CjpNamensSchoolForm } from "@/components/admin/cjp-namens-school-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form";
import { listOrganizations } from "@/lib/admin/queries";
import { requireAdmin } from "@/lib/auth/session";
import { formatEuroCents, formatShortDate } from "@/lib/format";
import { getAanvraagGegevens } from "@/lib/tegoed/queries";
import { stelAanvraagVoor } from "@/lib/tegoed/voorstel";
import { maakAanvraagNamensSchoolAction } from "../actions";

export const metadata: Metadata = { title: "CJP-tegoed bijschrijven" };
export const dynamic = "force-dynamic";

/**
 * CJP-tegoed bijschrijven namens een school, in twee stappen: eerst de school of
 * locatie kiezen, dan het formulier met wat er al bekend is. Het kiezen gaat
 * via het adres (?organisatie=), zodat het ook zonder javascript werkt en de
 * pagina na verversen hetzelfde laat zien.
 */
export default async function NieuweCjpAanvraagPage({
  searchParams,
}: {
  searchParams: Promise<{ organisatie?: string; zoek?: string }>;
}) {
  await requireAdmin();
  const { organisatie: gekozen, zoek } = await searchParams;

  return (
    <>
      <Link
        href="/admin/cjp-tegoed"
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"
      >
        <ArrowLeft aria-hidden className="size-4" />
        CJP-tegoed
      </Link>
      <h1 className="mb-2 text-[30px]">CJP-tegoed bijschrijven</h1>
      <p className="mb-6 max-w-3xl text-[15px] text-muted">
        Voor als een school het bedrag aan jullie doorgeeft in plaats van het zelf in het klantportaal te doen. Het
        tegoed staat er meteen, zonder aanvraag die je nog moet bevestigen.
      </p>

      {gekozen ? <Formulier organizationId={gekozen} /> : <KiesSchool zoek={zoek ?? ""} />}
    </>
  );
}

async function KiesSchool({ zoek }: { zoek: string }) {
  const organisaties = await listOrganizations(zoek);

  return (
    <Card>
      <CardHeader title="1. Kies de school of locatie" />
      <CardBody className="space-y-4">
        <form method="get" className="flex flex-wrap items-end gap-2">
          <Field label="Zoeken op naam" htmlFor="zoek" className="min-w-0 flex-1">
            <Input id="zoek" name="zoek" defaultValue={zoek} placeholder="Bijvoorbeeld De Linde" />
          </Field>
          <button
            type="submit"
            className="inline-flex min-h-11 items-center rounded-pill border border-line bg-white px-4 text-sm font-semibold hover:bg-surface-2"
          >
            Zoeken
          </button>
        </form>

        {organisaties.length === 0 ? (
          <EmptyState
            title={zoek ? "Niets gevonden" : "Nog geen organisaties"}
            description={zoek ? "Probeer een deel van de naam." : "Voeg eerst de school toe bij Organisatiebeheer."}
          />
        ) : (
          <ul className="divide-y divide-line-soft rounded-card border border-line-soft">
            {organisaties.map((organisatie) => (
              <li key={organisatie.id}>
                <Link
                  href={`/admin/cjp-tegoed/nieuw?organisatie=${organisatie.id}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{organisatie.name}</span>
                    <span className="block text-sm text-muted">
                      {[organisatie.city, organisatie.cjp_school_number ? `CJP ${organisatie.cjp_school_number}` : null]
                        .filter(Boolean)
                        .join(" · ") || "Geen plaats of CJP-nummer bekend"}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold">Kiezen</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

async function Formulier({ organizationId }: { organizationId: string }) {
  const gegevens = await getAanvraagGegevens(organizationId);

  if (!gegevens) {
    return (
      <Alert tone="danger" title="Deze organisatie bestaat niet (meer)">
        <Link href="/admin/cjp-tegoed/nieuw" className="underline underline-offset-4">
          Kies een andere school
        </Link>
      </Alert>
    );
  }

  const voorstel = stelAanvraagVoor(gegevens.organisatie, gegevens.contacten);

  return (
    <Card>
      <CardHeader
        title={`2. Tegoed voor ${gegevens.organisatie.name}`}
        description={
          voorstel.herkomst === "contactpersoon"
            ? "De gegevens van de budgethouder komen van een contactpersoon van deze locatie. Kijk ze na."
            : voorstel.herkomst === "organisatie"
              ? "Er is nog geen contactpersoon; de gegevens komen van de organisatie zelf. Vul de naam van de budgethouder aan."
              : "Er is nog niets bekend van een budgethouder. Vul de gegevens in."
        }
        action={
          <Link href="/admin/cjp-tegoed/nieuw" className="text-sm font-semibold underline underline-offset-4">
            Andere school
          </Link>
        }
      />
      <CardBody className="space-y-4">
        {gegevens.openAanvraag ? (
          <Alert tone="warning" title="De school heeft zelf al een aanvraag gedaan">
            Aangevraagd op {formatShortDate(gegevens.openAanvraag.created_at)} voor{" "}
            {formatEuroCents(gegevens.openAanvraag.amount_cents)}. Bevestig of wijs die eerst af op de{" "}
            <Link href="/admin/cjp-tegoed" className="underline underline-offset-4">
              CJP-pagina
            </Link>
            .
          </Alert>
        ) : (
          <CjpNamensSchoolForm
            organizationId={gegevens.organisatie.id}
            voorstel={voorstel}
            action={maakAanvraagNamensSchoolAction}
          />
        )}
      </CardBody>
    </Card>
  );
}
