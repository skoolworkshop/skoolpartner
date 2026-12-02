import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, ChevronRight, Download, Receipt, Wallet } from "lucide-react";

import { PageHeader } from "@/components/portal/page-header";
import { InvoiceStatusBadge } from "@/components/portal/status-badges";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Kerncijfer, Kerncijfers } from "@/components/ui/stijl";
import { requireMember } from "@/lib/auth/session";
import { formatEuroCents, formatShortDate } from "@/lib/format";
import { getInvoiceDetail } from "@/lib/portal/queries";

export const metadata: Metadata = { title: "Factuur", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Moneybird zet kopjes tussen sterretjes, zoals "*4HAVO*". Die tonen we zonder. */
function schoon(tekst: string | null): string {
  return (tekst ?? "").replace(/\*/g, "").trim();
}

function aantal(waarde: number | null): string {
  if (waarde == null) return "";
  return Number.isInteger(waarde) ? String(waarde) : waarde.toLocaleString("nl-NL");
}

/**
 * Eén factuur: de regels, de boeking waar hij bij hoort en de pdf. Een
 * factuur van een andere school geeft een 404.
 */
export default async function FactuurPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireMember();
  const gevonden = await getInvoiceDetail(session.activeOrganizationId, id);
  if (!gevonden) notFound();

  const { invoice, regels, boekingen } = gevonden;
  const open = invoice.fully_paid ? 0 : (invoice.total_unpaid_cents ?? 0);

  return (
    <>
      <PageHeader
        backHref="/facturen"
        backLabel="Terug naar facturen"
        eyebrow="Factuur"
        title={`Factuur ${invoice.invoice_number ?? ""}`.trim()}
        description={[
          formatShortDate(invoice.invoice_date),
          invoice.due_date ? `vervalt ${formatShortDate(invoice.due_date)}` : null,
          invoice.reference,
        ]
          .filter(Boolean)
          .join(" · ")}
        action={
          <a
            href={`/facturen/${invoice.id}/pdf`}
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-11 items-center gap-2 rounded-pill bg-accent px-5 font-display font-semibold text-ink transition-colors hover:bg-accent-strong hover:text-white"
          >
            <Download aria-hidden className="size-4" />
            Pdf openen
          </a>
        }
      />

      <Kerncijfers kolommen={3} className="mb-5">
        <Kerncijfer label="Totaal" waarde={formatEuroCents(invoice.total_incl_cents ?? 0)} icon={Receipt} />
        <Kerncijfer label="Nog te betalen" waarde={formatEuroCents(open)} icon={Wallet} />
        <Kerncijfer
          label="Factuurdatum"
          waarde={formatShortDate(invoice.invoice_date)}
          toelichting={invoice.due_date ? `Vervalt ${formatShortDate(invoice.due_date)}` : undefined}
          icon={CalendarDays}
        />
      </Kerncijfers>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card className="overflow-hidden">
          <CardHeader title="Factuurregels" action={<InvoiceStatusBadge state={invoice.state} />} />
          {regels.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line-soft text-left text-xs uppercase tracking-wide text-muted">
                    <th className="px-5 py-2 font-semibold">Omschrijving</th>
                    <th className="px-3 py-2 text-right font-semibold">Aantal</th>
                    <th className="px-5 py-2 text-right font-semibold">Bedrag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {regels.map((regel) => {
                    // Een regel zonder bedrag is een kopje, zoals de klas.
                    const kopje = !regel.total_cents && !regel.price_cents;
                    return (
                      <tr key={regel.id} className={kopje ? "bg-surface-2" : ""}>
                        <td className={`px-5 py-2 align-top whitespace-pre-line ${kopje ? "font-semibold" : ""}`}>
                          {schoon(regel.description)}
                        </td>
                        <td className="px-3 py-2 text-right align-top tabular-nums">
                          {kopje ? "" : aantal(regel.amount)}
                        </td>
                        <td className="px-5 py-2 text-right align-top tabular-nums">
                          {kopje ? "" : formatEuroCents(regel.total_cents ?? 0)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line">
                    <td className="px-5 py-3 font-semibold" colSpan={2}>
                      Totaal
                    </td>
                    <td className="px-5 py-3 text-right font-display tabular-nums">
                      {formatEuroCents(invoice.total_incl_cents ?? 0)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <CardBody>
              <p className="text-sm text-muted">De regels staan in de pdf.</p>
            </CardBody>
          )}
        </Card>

        <Card className="h-fit overflow-hidden">
          <CardHeader title="Hoort bij" />
          {boekingen.length > 0 ? (
            <ul className="divide-y divide-line-soft">
              {boekingen.map((boeking) => (
                <li key={boeking.id}>
                  <Link
                    href={`/boekingen/${boeking.id}`}
                    className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-surface-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{boeking.workshop_name}</span>
                      <span className="block text-sm text-muted">{formatShortDate(boeking.scheduled_date)}</span>
                    </span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <CardBody>
              <p className="text-sm text-muted">Deze factuur is nog niet aan een boeking gekoppeld.</p>
            </CardBody>
          )}
        </Card>
      </div>
    </>
  );
}
