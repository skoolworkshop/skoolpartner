"use client";

import { useRef } from "react";
import { X } from "lucide-react";

import { cellenVan, type RondeCel } from "@/lib/inschrijving/cellen";

/**
 * Een klas aanklikken en in een pop-up zien wie erin zit.
 *
 * Alleen in het beheer. Per leerling staat erbij wat hij per ronde heeft,
 * en of hij al klaar is. Pauzes staan er niet in: daar valt niets te kiezen.
 *
 * Een gewone dialog van de browser: sluit met Escape, met het kruisje en met
 * een klik naast de pop-up, en werkt met een toetsenbord.
 */

export interface KlasInhoud {
  rondes: string[];
  /** De tijd per ronde, zoals "09:15 tot 10:15". */
  tijden?: string[];
  leerlingen: { naam: string; perRonde: string[]; cellen?: RondeCel[]; vrijgesteld: boolean }[];
}

function isOpen(waarde: string): boolean {
  return waarde === "Nog niet ingedeeld";
}

export function KlasPopup({
  naam,
  aantal,
  inhoud,
}: {
  naam: string;
  aantal: string;
  inhoud: KlasInhoud | null;
}) {
  const venster = useRef<HTMLDialogElement>(null);
  const leerlingen = inhoud?.leerlingen ?? [];
  const klaar = leerlingen.filter((leerling) => leerling.vrijgesteld || !leerling.perRonde.some(isOpen)).length;

  return (
    <>
      <button
        type="button"
        onClick={() => venster.current?.showModal()}
        className="cursor-pointer text-left font-semibold underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-strong"
      >
        {naam}
      </button>

      <dialog
        ref={venster}
        aria-labelledby={`klas-${naam}`}
        className="m-auto w-[min(56rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] rounded-card p-0 shadow-raise backdrop:bg-ink/50"
        onClick={(event) => {
          if (event.target === venster.current) venster.current?.close();
        }}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line-soft bg-ink px-5 py-4 text-white">
          <div>
            <h3 id={`klas-${naam}`} className="text-[20px] text-white">
              {naam}
            </h3>
            <p className="text-sm text-white/70">
              {aantal}
              {leerlingen.length > 0 ? ` · ${klaar} klaar, ${leerlingen.length - klaar} nog niet` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => venster.current?.close()}
            className="rounded-pill p-1.5 text-white/80 hover:bg-white/10 hover:text-white"
            aria-label="Sluiten"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>

        {leerlingen.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">Er staan nog geen leerlingen in deze klas.</p>
        ) : (
          // Vaste kolommen: elke ronde even breed, de namen in een eigen kolom die
          // blijft staan als je opzij schuift.
          <div className="overflow-auto">
            <table
              className="w-full table-fixed border-collapse text-sm"
              // Namen 9rem en elke ronde minstens 10rem: op een telefoon schuif je
              // dan opzij in plaats van dat kopjes en namen gaan breken.
              style={{ minWidth: `${9 + (inhoud?.rondes.length ?? 0) * 10}rem` }}
            >
              <colgroup>
                <col className="w-36 sm:w-52" />
                {inhoud?.rondes.map((ronde) => (
                  <col key={ronde} />
                ))}
              </colgroup>
              <thead className="sticky top-0 z-10 bg-surface-2 text-left">
                <tr className="border-b border-line-soft align-bottom">
                  <th className="sticky left-0 bg-surface-2 py-2 pr-3 pl-4 sm:pl-5 text-xs font-semibold tracking-wide text-muted uppercase">
                    Leerling
                  </th>
                  {inhoud?.rondes.map((ronde, index) => (
                    <th key={ronde} className="px-3 py-2">
                      <span className="block text-xs font-semibold tracking-wide text-muted uppercase">{ronde}</span>
                      {inhoud.tijden?.[index] ? (
                        <span className="block text-xs font-normal tabular-nums text-muted">
                          {inhoud.tijden[index].replace(/\s*tot\s*/i, "–")}
                        </span>
                      ) : null}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {leerlingen.map((leerling, index) => (
                  <tr key={`${leerling.naam}-${index}`} className="align-top">
                    <td className="sticky left-0 bg-white py-2.5 pr-3 pl-4 font-medium sm:pl-5">
                      <span className="block break-words">{leerling.naam}</span>
                      {leerling.vrijgesteld ? <span className="block text-xs text-muted">vrijgesteld</span> : null}
                    </td>
                    {cellenVan(leerling).map((cel, ronde) => (
                      <td key={ronde} className="px-3 py-2.5">
                        {cel.soort === "open" ? (
                          <span className="text-danger">Nog niets</span>
                        ) : cel.soort === "vrijgesteld" ? (
                          <span className="text-muted">Vrijgesteld</span>
                        ) : (
                          <>
                            <span className="block font-medium break-words">{cel.workshop}</span>
                            {cel.ruimte ? <span className="block text-xs break-words text-muted">{cel.ruimte}</span> : null}
                          </>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </dialog>
    </>
  );
}
