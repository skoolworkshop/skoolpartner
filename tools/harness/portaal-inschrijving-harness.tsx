import { InschrijvingDetail } from "@/components/portal/inschrijving-detail";
import { MobileNav, SidebarNav } from "@/components/portal/portal-nav";
import type { LijstGegevens } from "@/lib/inschrijving/lijsten";

/**
 * Visuele controle van Inschrijvingen in het klantportaal.
 *
 * Een dag die nog open staat, met een paar leerlingen die klaar zijn, een
 * paar die half zijn en een paar die nog niets kozen. Daaronder de navigatie
 * met het extra menu-item, want onderaan op een telefoon staan er dan acht.
 */

const rondes = [
  { id: "r1", label: "Workshopronde 1", tijd: "09:15 tot 10:15", pauze: false },
  { id: "r2", label: "Workshopronde 2", tijd: "10:45 tot 11:45", pauze: false },
  { id: "p", label: "Pauze", tijd: "11:45 tot 12:30", pauze: true },
  { id: "r3", label: "Workshopronde 3", tijd: "13:00 tot 14:00", pauze: false },
];

const uitvoeringen = [
  ["s1", "r1", "Workshop Ghetto Drums", "Aula"],
  ["s2", "r1", "Workshop Graffiti", "Buiten"],
  ["s3", "r2", "Workshop DJ Skills", "Lokaal 1.04"],
  ["s4", "r2", "Workshop Hiphop", "Gymzaal"],
  ["s5", "r3", "Workshop Streetart", "Buiten"],
  ["s6", "r3", "Workshop Ghetto Drums", "Aula"],
].map(([id, rondeId, workshopNaam, ruimte]) => ({
  id,
  rondeId,
  workshopNaam,
  label: null,
  ruimte,
  docent: null,
  maximum: 25,
}));

function leerling(id: string, naam: string, klas: string, keuzes: Record<string, string>, vrijgesteld = false) {
  return { id, naam, groepNaam: klas, vrijgesteld, code: "ABCD-2345", keuzes };
}

const gegevens = {
  dag: { naam: "Cultuurdag", datumTekst: "woensdag 16 december", organisatie: "Scholengemeenschap De Rotonde", locatie: "Breda" },
  rondes,
  uitvoeringen,
  deelnemers: [
    leerling("1", "Lissa van der Velde", "1 HAVO", { r1: "s1", r2: "s3", r3: "s5" }),
    leerling("2", "Jan-Peter Bakker", "1 HAVO", { r1: "s2" }),
    leerling("3", "Ilse Mooren-Verstegen", "1 HAVO", {}, true),
    leerling("4", "Fenna de Jong", "1 HAVO", {}),
    leerling("5", "Youssef El Amrani", "2 VWO", { r1: "s2", r2: "s4", r3: "s6" }),
    leerling("6", "Daan Visser", "2 VWO", { r1: "s1", r2: "s4" }),
    leerling("7", "Mila Kowalczyk-Hendriksen", "2 VWO", {}),
  ],
} as unknown as LijstGegevens;

export function Harness() {
  return (
    <div className="lg:grid lg:grid-cols-[268px_minmax(0,1fr)]">
      <aside className="hidden border-r border-line-soft bg-white px-5 py-6 lg:block">
        <SidebarNav toonInschrijvingen />
      </aside>
      <main className="mx-auto w-full max-w-5xl px-4 pb-28 pt-6 sm:px-6 lg:px-8">
        <InschrijvingDetail
          dag={{
            id: "dag",
            naam: "Cultuurdag",
            datum: "2026-12-16",
            locatie: "Breda",
            status: "open",
            bewaarTot: "2027-01-15",
            sluitOp: "2026-12-09T17:00:00+01:00",
          }}
          gegevens={gegevens}
          vandaag="2026-11-30"
          downloads={[
            { label: "Klassenlijsten (Excel)", href: "/bestand/klassen-xlsx" },
            { label: "Workshoplijsten (Excel)", href: "/bestand/workshops-xlsx" },
            { label: "Klassenlijsten (PDF)", href: "/bestand/klassen-pdf" },
            { label: "Workshoplijsten (PDF)", href: "/bestand/workshops-pdf" },
          ]}
        />
      </main>
      <MobileNav toonInschrijvingen />
    </div>
  );
}
