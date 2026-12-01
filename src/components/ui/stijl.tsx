import Link from "next/link";
import type { LucideIcon } from "lucide-react";

import { formatShortDate } from "@/lib/format";

/**
 * De bouwstenen van de SkoolPartner-stijl, voor beheer en klant gelijk:
 * een kalenderblaadje voor een datum, een kerncijfer met een wit icoon in een
 * oranje rondje, en een paginakop met een oranje bovenregel.
 */

/** Dag en maand als een klein zwart kalenderblaadje. */
export function DatumBlok({ datum }: { datum: string | null }) {
  if (!datum) {
    return (
      <span className="grid size-12 shrink-0 place-items-center rounded-card bg-surface-3 text-xs text-muted">?</span>
    );
  }
  const moment = new Date(`${datum.slice(0, 10)}T12:00:00`);
  return (
    <span
      className="flex size-12 shrink-0 flex-col items-center justify-center rounded-card bg-ink text-white"
      title={formatShortDate(datum)}
    >
      <span className="font-display text-lg leading-none">{moment.getDate()}</span>
      <span className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-accent">
        {moment.toLocaleDateString("nl-NL", { month: "short" }).replace(".", "")}
      </span>
    </span>
  );
}

/**
 * Een kerncijfer: wit icoon in een oranje rondje, het getal groot erachter.
 * Met een link komt de tegel bij aanwijzen iets omhoog en wordt het rondje
 * zwart.
 */
export function Kerncijfer({
  label,
  waarde,
  icon: Icon,
  href,
  toelichting,
}: {
  label: string;
  waarde: string;
  icon: LucideIcon;
  href?: string;
  toelichting?: string;
}) {
  const inhoud = (
    <>
      <span className="grid size-11 shrink-0 place-items-center rounded-pill bg-accent text-white transition-colors group-hover:bg-ink motion-reduce:transition-none">
        <Icon aria-hidden className="size-5" />
      </span>
      <span className="min-w-0">
        <span className="block font-display text-[26px] leading-none tabular-nums">{waarde}</span>
        <span className="mt-1 block text-sm text-muted">{label}</span>
        {toelichting ? <span className="block text-xs text-muted-soft">{toelichting}</span> : null}
      </span>
    </>
  );

  const klassen =
    "group flex items-center gap-4 rounded-card border border-line-soft bg-white p-5 shadow-card";

  return href ? (
    <Link
      href={href}
      className={`${klassen} transition hover:-translate-y-0.5 hover:border-accent hover:shadow-raise motion-reduce:transform-none motion-reduce:transition-none`}
    >
      {inhoud}
    </Link>
  ) : (
    <div className={klassen}>{inhoud}</div>
  );
}

/** Een rij kerncijfers. Twee naast elkaar op een telefoon, tot vier breed. */
export function Kerncijfers({
  children,
  kolommen = 4,
  className = "",
}: {
  children: React.ReactNode;
  kolommen?: 2 | 3 | 4;
  className?: string;
}) {
  const breed = kolommen === 4 ? "lg:grid-cols-4" : kolommen === 3 ? "lg:grid-cols-3" : "";
  return <div className={`grid gap-4 sm:grid-cols-2 ${breed} ${className}`}>{children}</div>;
}

/**
 * De kop van een beheerpagina: oranje bovenregel, titel, een korte uitleg en
 * rechts eventueel een knop. Zelfde opbouw als in het klantportaal.
 */
export function BeheerKop({
  bovenregel,
  titel,
  uitleg,
  actie,
}: {
  bovenregel: string;
  titel: string;
  uitleg?: React.ReactNode;
  actie?: React.ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="eyebrow">{bovenregel}</p>
        <h1 className="text-[30px]">{titel}</h1>
        {uitleg ? <p className="mt-1 max-w-3xl text-[15px] text-muted">{uitleg}</p> : null}
      </div>
      {actie ? <div className="shrink-0">{actie}</div> : null}
    </header>
  );
}
