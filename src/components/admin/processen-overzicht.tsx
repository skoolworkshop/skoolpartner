import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import type { Oordeel, ProcesStand } from "@/lib/processen/regels";

const OORDEEL: Record<Oordeel, { label: string; toon: BadgeTone }> = {
  ok: { label: "Gelukt", toon: "success" },
  bezig: { label: "Bezig", toon: "info" },
  mislukt: { label: "Mislukt", toon: "danger" },
  gemist: { label: "Niet gedraaid", toon: "danger" },
  nooit: { label: "Nog niet gedraaid", toon: "neutral" },
};

/**
 * Per automatische taak: wanneer hij liep, of het lukte, hoeveel er is
 * verwerkt en de foutmelding als die er is.
 */
export function ProcessenOverzicht({ standen }: { standen: ProcesStand[] }) {
  return (
    <Card className="mb-5 overflow-hidden">
      <CardHeader
        title="Automatische processen"
        description="Gaat er iets mis of draait een taak niet op tijd, dan krijgt het supportadres een mail."
      />
      <ul className="divide-y divide-line-soft border-t border-line-soft">
        {standen.map((stand) => {
          const oordeel = OORDEEL[stand.oordeel];
          return (
            <li key={stand.sleutel} className="space-y-2 px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">{stand.naam}</p>
                  <p className="text-sm text-muted">{stand.schema}</p>
                </div>
                <Badge tone={oordeel.toon}>{oordeel.label}</Badge>
              </div>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-muted">
                    {stand.sleutel === "moneybird-webhook" ? "Laatste melding" : "Laatste uitvoering"}
                  </dt>
                  <dd className="font-medium">
                    {stand.laatsteUitvoering ? formatDateTime(stand.laatsteUitvoering) : "Nog geen"}
                  </dd>
                </div>
                {stand.sleutel !== "moneybird-webhook" ? (
                  <>
                    <div>
                      <dt className="text-muted">Laatst gelukt</dt>
                      <dd className="font-medium">
                        {stand.laatsteSucces ? formatDateTime(stand.laatsteSucces) : "Nog niet"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Verwerkt</dt>
                      <dd className="font-medium tabular-nums">{stand.aantal ?? 0}</dd>
                    </div>
                  </>
                ) : null}
              </dl>
              {stand.oordeel === "gemist" ? (
                <p className="text-sm text-danger">
                  Deze taak heeft langer dan {stand.maxUren} uur niet gedraaid.
                </p>
              ) : null}
              {stand.laatsteFout && stand.oordeel !== "ok" ? (
                <p className="break-words text-sm text-danger">Foutmelding: {stand.laatsteFout}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
