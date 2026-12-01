import { CjpNamensSchoolForm } from "@/components/admin/cjp-namens-school-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";

/**
 * Visuele controle van "Nieuwe CJP-aanvraag" in het beheer: het formulier
 * met de voorgevulde gegevens van een school. Verzonnen gegevens.
 */

async function niets() {
  return { status: "idle" as const };
}

export function Harness() {
  return (
    <main className="mx-auto max-w-[1100px] space-y-6 px-4 py-8 sm:px-6">
      <h1 className="text-[30px]">Nieuwe CJP-aanvraag</h1>
      <Card>
        <CardHeader
          title="2. Aanvraag voor Scholengemeenschap De Rotonde, locatie Noord"
          description="De gegevens van de budgethouder komen van een contactpersoon van deze locatie. Kijk ze na."
          action={<span className="text-sm font-semibold underline underline-offset-4">Andere school</span>}
        />
        <CardBody>
          <CjpNamensSchoolForm
            organizationId="voorbeeld"
            minimumCents={100000}
            action={niets}
            voorstel={{
              schoolName: "Scholengemeenschap De Rotonde, locatie Noord",
              cjpSchoolNumber: "CJP-123456",
              holderName: "Heleen van der Velde-Bakker",
              holderEmail: "h.vandervelde@derotonde.example",
              holderPhone: "0612345678",
              herkomst: "contactpersoon",
            }}
          />
        </CardBody>
      </Card>
    </main>
  );
}
