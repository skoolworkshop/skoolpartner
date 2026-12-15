import type { Metadata } from "next";

import { ActionForm } from "@/components/admin/action-form";
import { BeheerKop } from "@/components/ui/stijl";
import {
  GmailApartAdresUitleg,
  GmailIdentityRows,
  GmailSendAsNotice,
} from "@/components/admin/gmail-details";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { requireAdmin } from "@/lib/auth/session";
import { integrationMode, missingCredentials, publicEnv, serverEnv } from "@/lib/env";
import { getSyncStates } from "@/lib/integrations/sync-state";
import { getGmailStatus } from "@/lib/integrations/health";
import { diagnoseGmail } from "@/lib/integrations/gmail/diagnose";
import { GmailDiagnose } from "@/components/admin/gmail-diagnose";
import { ProcessenOverzicht } from "@/components/admin/processen-overzicht";
import { standVanProcessen } from "@/lib/processen/bewaking";
import { koppelfout } from "@/lib/integrations/gmail/koppelfouten";
import { formatDateTime } from "@/lib/format";
import { meldMoneybirdWebhookAanAction, runSyncAction, testIntegrationAction } from "../actions";
import { webhookStatus } from "@/lib/integrations/moneybird/webhook";
import type { IntegrationSyncStateRow } from "@/lib/types/database";

export const metadata: Metadata = { title: "Integraties" };

const LABELS: Record<string, { title: string; description: string }> = {
  gmail: {
    title: "Gmail",
    description:
      "Leest boekingsbevestigingen van het boekingenadres en verstuurt functionele klantmails, zoals uitnodigingen en resultaten.",
  },
  moneybird: {
    title: "Moneybird",
    description:
      "Primaire financiële bron: facturen, bedragen en betaalstatus. Bepaalt wanneer SkoolPoints van 'in behandeling' naar 'beschikbaar' gaan.",
  },
};

export default async function AdminIntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ gekoppeld?: string; fout?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const [states, gmail, webhook, processen] = await Promise.all([
    getSyncStates() as Promise<IntegrationSyncStateRow[]>,
    getGmailStatus(),
    webhookStatus(),
    standVanProcessen(),
  ]);
  // Pas hierna, want de diagnose wil weten met welk account is gekoppeld.
  const diagnose = await diagnoseGmail(gmail.accountEmail);

  return (
    <>
      <BeheerKop bovenregel="Systeem" titel="Integraties" />

      {/*
        Zonder CRON_SECRET weigeren alle geplande taken: geen nachtelijke
        synchronisatie, geen opruimen. Dat moet bovenaan opvallen.
      */}
      {!serverEnv.cronSecret ? (
        <Alert tone="danger" title="De automatische taken draaien niet" className="mb-5">
          In Vercel ontbreekt de omgevingsvariabele CRON_SECRET. Daardoor worden boekingen en facturen niet
          automatisch opgehaald en worden leerlinggegevens niet opgeruimd. Voeg CRON_SECRET toe bij Vercel,
          Settings, Environment Variables (een lange willekeurige waarde, alleen Production) en zet daarna
          de laatste versie opnieuw live.
        </Alert>
      ) : null}

      {params.gekoppeld === "gmail" ? (
        <Alert tone="success" className="mb-5">
          Gmail is gekoppeld. Draai een synchronisatie om de eerste berichten op te halen.
        </Alert>
      ) : null}
      {params.fout ? (
        (() => {
          const fout = koppelfout(params.fout);
          return (
            <Alert tone="danger" title={fout.titel} className="mb-5">
              <p>{fout.uitleg}</p>
              {fout.stappen.length > 0 ? (
                <ol className="mt-2 list-inside list-decimal space-y-1">
                  {fout.stappen.map((stap) => (
                    <li key={stap}>{stap}</li>
                  ))}
                </ol>
              ) : null}
              <p className="mt-2 text-xs opacity-70">Code: {params.fout}</p>
            </Alert>
          );
        })()
      ) : null}

      <ProcessenOverzicht standen={processen} />

      <div className="grid gap-5 lg:grid-cols-2">
        {(["gmail", "moneybird"] as const).map((name) => {
          const mode = integrationMode(name);
          const missing = missingCredentials(name);
          const state = states.find((s) => s.integration === name);

          // Gmail is pas echt verbonden als er ook een token klaarstaat.
          // Voor de andere koppelingen is het hebben van credentials genoeg,
          // want die werken met een vast token uit de omgeving.
          const verbonden = name === "gmail" ? gmail.connected : mode === "live";
          const label = mode === "mock" ? "Testmodus" : verbonden ? "Verbonden" : "Niet verbonden";
          const toon = mode === "mock" ? "warning" : verbonden ? "success" : "danger";

          return (
            <Card key={name}>
              <CardHeader
                title={LABELS[name].title}
                description={LABELS[name].description}
                action={<Badge tone={toon}>{label}</Badge>}
              />
              <CardBody className="space-y-4">
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-muted">Status</dt>
                    <dd className="font-medium">{state?.status ?? "onbekend"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Laatst gesynchroniseerd</dt>
                    <dd className="font-medium">{formatDateTime(state?.last_success_at)}</dd>
                  </div>
                  {name === "gmail" ? <GmailIdentityRows status={gmail} /> : null}
                  <div>
                    <dt className="text-muted">Verwerkt</dt>
                    <dd className="font-medium">{state?.items_processed ?? 0}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Mislukte pogingen</dt>
                    <dd className="font-medium">{state?.retry_count ?? 0}</dd>
                  </div>
                </dl>

                {state?.last_error ? (
                  <Alert tone="danger" title="Laatste fout">
                    {state.last_error}
                  </Alert>
                ) : null}

                {missing.length > 0 ? (
                  <Alert tone="warning" title="Nog toe te voegen environment variables">
                    <ul className="mt-1 list-inside list-disc font-mono text-xs">
                      {missing.map((variable) => (
                        <li key={variable}>{variable}</li>
                      ))}
                    </ul>
                  </Alert>
                ) : null}

                <div className="flex flex-wrap items-center gap-3">
                  <ActionForm action={testIntegrationAction} submitLabel="Verbinding testen" inline>
                    <input type="hidden" name="integration" value={name} />
                  </ActionForm>

                  <ActionForm
                    action={runSyncAction}
                    submitLabel="Nu synchroniseren"
                    variant="secondary"
                    inline
                  >
                    <input type="hidden" name="integration" value={name} />
                  </ActionForm>

                  {name === "gmail" ? (
                    <ButtonLink href="/api/integrations/google/start" variant="secondary" size="sm">
                      {gmail.connected ? "Opnieuw koppelen" : "Gmail koppelen"}
                    </ButtonLink>
                  ) : null}
                </div>

                <p className="text-xs text-muted">
                  Een verbindingstest leest alleen. Er wordt nooit iets aangemaakt, gewijzigd of
                  verstuurd.
                </p>

                {name === "gmail" ? (
                  <>
                    <GmailSendAsNotice status={gmail} />
                    <GmailApartAdresUitleg status={gmail} />
                    <GmailDiagnose diagnose={diagnose} />
                  </>
                ) : null}

                {name === "gmail" ? (
                  <p className="text-xs text-muted">
                    Redirect URI voor Google Cloud:{" "}
                    <code className="break-all">
                      {publicEnv.siteUrl}/api/integrations/google/callback
                    </code>
                  </p>
                ) : null}
                {name === "moneybird" ? (
                  <div className="space-y-2 border-t border-line-soft pt-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">Facturen meteen binnen (webhook)</span>
                      <Badge tone={webhook.aangemeld ? "success" : "warning"}>
                        {webhook.aangemeld ? "Aan" : "Uit"}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted">
                      {webhook.laatsteMelding
                        ? `Moneybird meldt nieuwe en gewijzigde facturen meteen. Laatste melding: ${formatDateTime(webhook.laatsteMelding)}.`
                        : webhook.aangemeld
                          ? `Moneybird meldt elke nieuwe of gewijzigde factuur meteen.${
                              webhook.laatsteHttpStatus ? ` Laatste antwoord van ons: ${webhook.laatsteHttpStatus}.` : ""
                            }`
                          : webhook.onbekend
                            ? "Nog geen melding van Moneybird ontvangen. Maak de webhook aan in Moneybird (Instellingen, Externe koppelingen, Webhook aanmaken) met het adres hieronder. Zodra er een factuur verandert, staat hier Aan."
                            : "Nu komen facturen alleen binnen bij de synchronisatie. Met de webhook staat een factuur direct bij de klant."}
                    </p>
                    {webhook.fout ? <p className="text-sm text-danger">{webhook.fout}</p> : null}
                    {!webhook.aangemeld && webhook.ingesteld && !webhook.fout && !webhook.onbekend ? (
                      <ActionForm action={meldMoneybirdWebhookAanAction} submitLabel="Webhook aanzetten" />
                    ) : null}
                    <p className="text-xs text-muted">
                      Adres: <code className="break-all">{webhook.url}</code>
                    </p>
                  </div>
                ) : null}
              </CardBody>
            </Card>
          );
        })}

        <Card>
          <CardHeader
            title="Supabase"
            description="Database, authenticatie en Row Level Security."
            action={<Badge tone="success">Actief</Badge>}
          />
          <CardBody className="text-sm text-muted">
            <p>
              Project: <code className="break-all">{publicEnv.supabaseUrl || "niet ingesteld"}</code>
            </p>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
