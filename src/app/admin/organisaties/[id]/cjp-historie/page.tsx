import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronDown } from "lucide-react";

import { ActionForm } from "@/components/admin/action-form";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { BeheerKop } from "@/components/ui/stijl";
import { refundCjpCreditAction } from "@/app/admin/actions";
import { requireAdmin } from "@/lib/auth/session";
import { getOrganizationDetail } from "@/lib/admin/queries";
import { formatEuroCents, formatShortDate } from "@/lib/format";
import { getCreditBalanceForAdmin, getCreditLedgerForAdmin } from "@/lib/tegoed/queries";
import { CREDIT_TYPE_LABELS, type CreditType } from "@/lib/tegoed/regels";

export const metadata: Metadata = { title: "CJP-historie" };

const STAP = 100;

/**
 * De volledige CJP-historie van één locatie: elke regel met het saldo erna,
 * wie hem invoerde en waarom. Bij een afboeking kan het bedrag (deels) worden
 * teruggeboekt. Er wordt nooit een regel aangepast of verwijderd.
 */
export default async function CjpHistoriePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aantal?: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const aantal = Math.max(STAP, Number((await searchParams).aantal) || STAP);
  const detail = await getOrganizationDetail(id);
  if (!detail) notFound();

  const [saldo, grootboek] = await Promise.all([getCreditBalanceForAdmin(id), getCreditLedgerForAdmin(id, aantal)]);

  return (
    <>
      <Link
        href={`/admin/organisaties/${id}?tab=cjp`}
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"
      >
        <ArrowLeft aria-hidden className="size-4" />
        Terug naar {detail.organization.name}
      </Link>

      <BeheerKop
        bovenregel="CJP-tegoed"
        titel={`Historie ${detail.organization.name}`}
        uitleg={
          <>
            Beschikbaar: <strong>{formatEuroCents(saldo.available_cents)}</strong>. Elke regel blijft staan; een fout
            herstel je met een correctie of terugboeking.
          </>
        }
      />

      <Card className="overflow-hidden">
        <CardHeader
          title="Alle regels"
          description={`${grootboek.totaal} ${grootboek.totaal === 1 ? "regel" : "regels"}, nieuwste bovenaan.`}
        />
        {grootboek.rijen.length === 0 ? (
          <p className="border-t border-line-soft px-5 py-8 text-center text-muted">Nog geen regels.</p>
        ) : (
          <ul className="divide-y divide-line-soft border-t border-line-soft">
            {grootboek.rijen.map((regel) => {
              const nog = regel.type === "spend" ? -regel.amount_cents - regel.teruggeboekt_cents : 0;
              return (
                <li key={regel.id} className="space-y-2 px-5 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {CREDIT_TYPE_LABELS[regel.type as CreditType] ?? regel.type}
                        {regel.booking_workshop_name ? ` · ${regel.booking_workshop_name}` : ` · ${regel.description}`}
                      </p>
                      <p className="text-sm text-muted">
                        {formatShortDate(regel.occurred_at)}
                        {regel.invoerder ? ` · ${regel.invoerder}` : ""}
                        {regel.invoice_number ? ` · factuur ${regel.invoice_number}` : ""}
                        {` · schooljaar ${regel.school_year}`}
                      </p>
                      {regel.note ? (
                        <p className="break-words text-sm">
                          {regel.type === "correction" || regel.type === "refund" ? "Reden: " : "Notitie: "}
                          {regel.note}
                        </p>
                      ) : null}
                      {regel.type === "spend" && regel.teruggeboekt_cents > 0 ? (
                        <p className="text-sm text-muted">
                          Teruggeboekt: {formatEuroCents(regel.teruggeboekt_cents)}
                        </p>
                      ) : null}
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className={`font-display text-lg ${regel.amount_cents > 0 ? "text-success" : "text-ink"}`}>
                        {regel.amount_cents > 0 ? "+" : "−"}
                        {formatEuroCents(Math.abs(regel.amount_cents))}
                      </p>
                      <p className="text-sm text-muted">saldo {formatEuroCents(regel.saldo_na_cents)}</p>
                    </div>
                  </div>

                  {nog > 0 ? (
                    <details className="group">
                      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm font-semibold underline underline-offset-4">
                        Terugboeken
                        <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
                      </summary>
                      <div className="pt-3">
                        <ActionForm action={refundCjpCreditAction} submitLabel="Terugboeken">
                          <input type="hidden" name="organization_id" value={id} />
                          <input type="hidden" name="transaction_id" value={regel.id} />
                          <input type="hidden" name="nog_cents" value={nog} />
                          <input type="hidden" name="sleutel" value={crypto.randomUUID()} />
                          <div className="grid gap-3 sm:grid-cols-2">
                            <Field
                              label="Bedrag"
                              htmlFor={`terug-bedrag-${regel.id}`}
                              hint={`Nog terug te boeken: ${formatEuroCents(nog)}`}
                              required
                            >
                              <Input id={`terug-bedrag-${regel.id}`} name="amount" inputMode="decimal" required />
                            </Field>
                            <Field label="Reden" htmlFor={`terug-reden-${regel.id}`} required>
                              <Input id={`terug-reden-${regel.id}`} name="reden" minLength={3} maxLength={1000} required />
                            </Field>
                          </div>
                        </ActionForm>
                      </div>
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {grootboek.totaal > grootboek.rijen.length ? (
          <div className="border-t border-line-soft px-5 py-3">
            <Link
              href={`/admin/organisaties/${id}/cjp-historie?aantal=${aantal + STAP}`}
              className="text-sm font-semibold underline underline-offset-4"
            >
              Meer regels tonen
            </Link>
          </div>
        ) : null}
      </Card>
    </>
  );
}
