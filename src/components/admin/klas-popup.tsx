"use client";

import { useRef } from "react";
import { X } from "lucide-react";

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
  leerlingen: { naam: string; perRonde: string[]; vrijgesteld: boolean }[];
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
          <div className="overflow-auto">
            <table className="w-full border-collapse text-sm">
              <thead className="sticky top-0 bg-accent-wash text-left">
                <tr>
                  <th className="px-5 py-2 font-semibold">Leerling</th>
                  {inhoud?.rondes.map((ronde) => (
                    <th key={ronde} className="px-3 py-2 font-semibold whitespace-nowrap">
                      {ronde}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {leerlingen.map((leerling, index) => (
                  <tr key={`${leerling.naam}-${index}`}>
                    <td className="px-5 py-2 font-medium whitespace-nowrap">
                      {leerling.naam}
                      {leerling.vrijgesteld ? <span className="ml-1 text-xs text-muted">(vrijgesteld)</span> : null}
                    </td>
                    {leerling.perRonde.map((waarde, ronde) => (
                      <td key={ronde} className={`px-3 py-2 ${isOpen(waarde) ? "text-danger" : ""}`}>
                        {isOpen(waarde) ? "Nog niets" : waarde}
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
