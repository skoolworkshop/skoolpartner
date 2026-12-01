import type { Metadata } from "next";
import { FolderDown } from "lucide-react";
import { BeheerKop } from "@/components/ui/stijl";

import { ActionForm } from "@/components/admin/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form";
import { requireAdmin } from "@/lib/auth/session";
import { listOrganizations } from "@/lib/admin/queries";
import { formatDateTime } from "@/lib/format";
import { getAllResults } from "@/lib/results/service";
import { getSettings } from "@/lib/settings";
import {
  addResultLinkAction,
  deleteResultAction,
  deleteResultFileAction,
  publishResultAction,
} from "../actions";
import { NewResultForm } from "./new-result-form";
import { ResultUploader } from "./uploader";

export const metadata: Metadata = { title: "Resultaten" };

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export default async function AdminResultsPage() {
  await requireAdmin();

  const [results, organizations, settings] = await Promise.all([
    getAllResults(),
    listOrganizations(),
    getSettings(),
  ]);

  return (
    <>
      <BeheerKop
        bovenregel="Uitvoering"
        titel="Resultaten van workshops"
        uitleg={
          <>
        Zet hier het werk klaar dat tijdens een workshop is gemaakt. Zolang een set nog concept
        is, ziet de klant niets. Bij publiceren gaat er één mail naar de contactpersoon van de
        boeking en staan de bestanden {settings.results_available_days} dagen klaar. Daarna worden
        ze echt verwijderd en blijft er nog {settings.results_notice_days} dagen een melding staan.
          </>
        }
      />

      {results.length === 0 ? (
        <Card>
          <EmptyState
            icon={FolderDown}
            title="Nog geen sets"
            description="Maak hieronder een set aan en voeg daarna bestanden of links toe."
          />
        </Card>
      ) : (
        <div className="space-y-5">
          {results.map((result) => {
            const organization = organizations.find((o) => o.id === result.organization_id);
            const concept = result.status === "concept";

            return (
              <Card key={result.id}>
                <CardHeader
                  title={result.title}
                  action={
                    concept ? (
                      <Badge tone="neutral">Concept</Badge>
                    ) : result.status === "expired" ? (
                      <Badge tone="neutral">Verlopen</Badge>
                    ) : (
                      <Badge tone="success">Gepubliceerd</Badge>
                    )
                  }
                />
                <CardBody className="space-y-4">
                  <p className="text-sm text-muted">
                    {organization?.name ?? "Onbekende organisatie"}
                    {result.published_at
                      ? ` · gepubliceerd ${formatDateTime(result.published_at)}`
                      : ""}
                    {result.expires_at && result.status === "published"
                      ? ` · beschikbaar tot ${formatDateTime(result.expires_at)}`
                      : ""}
                  </p>

                  {result.notified_email ? (
                    <p className="text-sm text-muted">
                      Mail naar {result.notified_email}
                      {result.notified_at ? ` op ${formatDateTime(result.notified_at)}` : ""}
                    </p>
                  ) : null}

                  {result.notify_error ? (
                    <Alert tone="warning" title="Let op bij de mail">
                      {result.notify_error}
                    </Alert>
                  ) : null}

                  {result.files.length > 0 ? (
                    <ul className="divide-y divide-line-soft rounded-card border border-line-soft">
                      {result.files.map((file) => (
                        <li
                          key={file.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                        >
                          <span className="min-w-0">
                            <span className="block break-words font-medium">{file.file_name}</span>
                            {file.description ? (
                              <span className="block break-words text-sm text-muted">{file.description}</span>
                            ) : null}
                            <span className="block break-all text-sm text-muted">
                              {file.kind === "link"
                                ? file.external_url
                                : file.removed_at
                                  ? "Verwijderd"
                                  : formatBytes(file.size_bytes)}
                            </span>
                          </span>
                          {concept ? (
                            <ActionForm
                              action={deleteResultFileAction}
                              submitLabel="Verwijderen"
                              variant="ghost"
                              inline
                            >
                              <input type="hidden" name="file_id" value={file.id} />
                            </ActionForm>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted">Nog geen bestanden of links toegevoegd.</p>
                  )}

                  {concept ? (
                    <div className="space-y-4 rounded-card bg-surface-2 p-4">
                      <ActionForm action={addResultLinkAction} submitLabel="Downloadlink toevoegen">
                        <input type="hidden" name="result_id" value={result.id} />
                        <Field label="Bestandsnaam" htmlFor={`file-name-${result.id}`}>
                          <Input id={`file-name-${result.id}`} name="file_name" required placeholder="Foto's workshop" />
                        </Field>
                        <Field label="Downloadlink" htmlFor={`url-${result.id}`}>
                          <Input
                            id={`url-${result.id}`}
                            name="url"
                            type="url"
                            placeholder="https://we.tl/..."
                          />
                        </Field>
                        <Field label="Omschrijving" htmlFor={`description-${result.id}`}>
                          <Input
                            id={`description-${result.id}`}
                            name="description"
                            placeholder="Bijvoorbeeld: aftermovie in hoge resolutie"
                          />
                        </Field>
                      </ActionForm>

                      <details className="rounded-card border border-line-soft bg-surface-1 p-4">
                        <summary className="cursor-pointer font-semibold">Toch een bestand uploaden</summary>
                        <div className="mt-3">
                          <ResultUploader resultId={result.id} maxMb={settings.results_max_upload_mb} />
                        </div>
                      </details>

                      <div className="flex flex-wrap gap-3">
                        <ActionForm
                          action={publishResultAction}
                          submitLabel="Publiceren en mailen"
                          inline
                        >
                          <input type="hidden" name="result_id" value={result.id} />
                        </ActionForm>

                        <ActionForm
                          action={deleteResultAction}
                          submitLabel="Set verwijderen"
                          variant="danger"
                          inline
                        >
                          <input type="hidden" name="result_id" value={result.id} />
                        </ActionForm>
                      </div>
                    </div>
                  ) : (
                    <ActionForm
                      action={deleteResultAction}
                      submitLabel="Set verwijderen"
                      variant="danger"
                      inline
                    >
                      <input type="hidden" name="result_id" value={result.id} />
                    </ActionForm>
                  )}
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}

      {/*
        Eerst wat er al is: daar wordt het meest in gewerkt. Een nieuwe set
        aanmaken staat eronder, ingeklapt, zodat hij niet als tweede formulier
        bovenaan in de weg zit. Zonder sets staat hij meteen open.
      */}
      <Card className="mt-6">
        <details open={results.length === 0} className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 font-semibold hover:bg-surface-2">
            <span>Nieuwe set aanmaken</span>
            <span aria-hidden className="text-muted transition-transform group-open:rotate-90">›</span>
          </summary>
          <CardBody className="border-t border-line-soft">
            <NewResultForm
              organizations={organizations.map((organization) => ({
                id: organization.id,
                name: organization.name,
                city: organization.city,
              }))}
              maxMb={settings.results_max_upload_mb}
            />
          </CardBody>
        </details>
      </Card>
    </>
  );
}
