import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Download, FileText, Wallet } from "lucide-react";

import { PageHeader } from "@/components/portal/page-header";
import { InvoiceStatusBadge } from "@/components/portal/status-badges";
import { Card } from "@/components/ui/card";
import { Kerncijfer, Kerncijfers } from "@/components/ui/stijl";
import { EmptyState } from "@/components/ui/feedback";
import { requireMember } from "@/lib/auth/session";
import { formatEuroCents, formatShortDate } from "@/lib/format";
import { getInvoices } from "@/lib/portal/queries";

export const metadata: Metadata = { title: "Facturen" };

export default async function InvoicesPage() {
  const session = await requireMember();
  const invoices = await getInvoices(session.activeOrganizationId);

  // Wat er nog open staat. Een concept of een oninbare factuur telt niet mee.
  const open = invoices.filter(
    (invoice) => !invoice.fully_paid && invoice.state !== "draft" && invoice.state !== "uncollectible",
  );
  const openBedrag = open.reduce((som, invoice) => som + (invoice.total_unpaid_cents ?? 0), 0);
  const openAantal = open.length;
  const betaald = invoices.filter((invoice) => invoice.fully_paid || invoice.state === "paid").length;

  return (
    <>
      <PageHeader
        backHref="/dashboard"
        backLabel="Terug naar dashboard"
        eyebrow="Administratie"
        title="Facturen"
        description="Alle facturen van je organisatie. Je ziet uitsluitend facturen van de organisatie waarvoor je geautoriseerd bent."
      />

      {invoices.length > 0 ? (
        <Kerncijfers kolommen={3} className="mb-5">
          <Kerncijfer label="Nog te betalen" waarde={formatEuroCents(openBedrag)} icon={Wallet} />
          <Kerncijfer label={openAantal === 1 ? "factuur staat open" : "facturen staan open"} waarde={String(openAantal)} icon={FileText} />
          <Kerncijfer label="Betaald" waarde={String(betaald)} icon={CheckCircle2} />
        </Kerncijfers>
      ) : null}

      <Card className="overflow-hidden">
        {invoices.length > 0 ? (
          <ul className="divide-y divide-line-soft">
            {invoices.map((invoice) => (
              <li
                key={invoice.id}
                className="relative flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-surface-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="font-display text-[17px]">
                    {/* De hele regel is klikbaar; de pdf-knop rechts blijft een eigen knop. */}
                    <Link href={`/facturen/${invoice.id}`} className="after:absolute after:inset-0 hover:underline">
                      Factuur {invoice.invoice_number ?? "(concept)"}
                    </Link>
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    {formatShortDate(invoice.invoice_date)}
                    {invoice.due_date ? ` · vervalt ${formatShortDate(invoice.due_date)}` : ""}
                    {invoice.reference ? ` · ${invoice.reference}` : ""}
                  </p>
                </div>
                <div className="relative z-10 flex shrink-0 items-center gap-4">
                  <span className="font-display text-lg">
                    {formatEuroCents(invoice.total_incl_cents)}
                  </span>
                  <InvoiceStatusBadge state={invoice.state} />
                  <a
                    href={`/facturen/${invoice.id}/pdf`}
                    target="_blank"
                    rel="noopener"
                    className="inline-flex items-center gap-1.5 rounded-pill border border-line px-3 py-1.5 text-sm font-semibold hover:bg-surface-2"
                  >
                    <Download aria-hidden className="size-4" />
                    <span className="hidden sm:inline">Bekijken</span>
                    <span className="sr-only">
                      Factuur {invoice.invoice_number ?? ""} openen als pdf
                    </span>
                  </a>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={FileText}
            title="Nog geen facturen"
            description="Zodra Skool Workshop een factuur verstuurt, verschijnt die hier automatisch."
          />
        )}
      </Card>
    </>
  );
}
