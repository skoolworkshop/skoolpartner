import { MobileNav, SidebarNav } from "@/components/portal/portal-nav";
import { InschrijvingDetail } from "@/components/portal/inschrijving-detail";
import { PresentieLijst } from "@/components/presentie/presentie-lijst";
import type { LijstGegevens } from "@/lib/inschrijving/lijsten";
import { presentieIndelingen } from "@/lib/inschrijving/presentie";

/**
 * Visuele controle van de digitale aanwezigheid, met een verzonnen school
 * en verzonnen leerlingen.
 *
 *   lijst         de presentielijst op een telefoon, ronde 2 is bezig
 *   lijst-klaar   dezelfde lijst, ronde 1 helemaal afgetekend
 *   portaal       het klantportaal van de school met het tabblad Aanwezigheid
 */

const rondes = [
  { id: "r1", label: "Workshopronde 1", tijd: "09:00 tot 10:00", pauze: false, begin: "09:00", eind: "10:00" },
  { id: "r2", label: "Workshopronde 2", tijd: "10:15 tot 11:15", pauze: false, begin: "10:15", eind: "11:15" },
  { id: "p", label: "Pauze", tijd: "11:15 tot 11:30", pauze: true, begin: "11:15", eind: "11:30" },
  { id: "r3", label: "Workshopronde 3", tijd: "11:30 tot 12:30", pauze: false, begin: "11:30", eind: "12:30" },
];

const uitvoeringen = [
  ["g1-1", "r1", "w-graffiti", "Groep 1", "Lokaal 1.04"],
  ["g1-2", "r2", "w-graffiti", "Groep 1", "Lokaal 1.04"],
  ["g1-3", "r3", "w-graffiti", "Groep 1", "Lokaal 1.04"],
  ["g2-1", "r1", "w-graffiti", "Groep 2", "Gymzaal"],
  ["g2-2", "r2", "w-graffiti", "Groep 2", "Gymzaal"],
  ["g2-3", "r3", "w-graffiti", "Groep 2", "Gymzaal"],
  ["p-1", "r1", "w-pen", null, "Mediatheek (eerste verdieping)"],
  ["p-2", "r2", "w-pen", null, "Mediatheek (eerste verdieping)"],
  ["p-3", "r3", "w-pen", null, "Mediatheek (eerste verdieping)"],
].map(([id, rondeId, workshopId, label, ruimte]) => ({
  id: id as string,
  rondeId: rondeId as string,
  workshopId: workshopId as string,
  workshopNaam: workshopId === "w-pen" ? "Workshop 3D-pen" : "Workshop Graffiti",
  label,
  ruimte,
  docent: null,
  maximum: 16,
}));

type Status = "aanwezig" | "afwezig";
function leerling(
  id: string,
  naam: string,
  klas: string,
  groep: "g1" | "g2" | "p",
  aanwezig: Partial<Record<"r1" | "r2" | "r3", Status>> = {},
) {
  const sessie = (ronde: number) => (groep === "p" ? `p-${ronde}` : `${groep}-${ronde}`);
  const keuzes = { r1: sessie(1), r2: sessie(2), r3: sessie(3) };
  return {
    id,
    naam,
    groepNaam: klas,
    vrijgesteld: false,
    keuzes,
    aanwezigheid: Object.fromEntries(
      Object.entries(aanwezig).map(([ronde, status]) => [ronde, { status, sessieId: keuzes[ronde as "r1"] }]),
    ),
  };
}

const deelnemers = [
  leerling("1", "Amira Bouzian", "Groep 7A", "g1", { r1: "aanwezig", r2: "aanwezig" }),
  leerling("2", "Bram de Wit", "Groep 7A", "g1", { r1: "aanwezig", r2: "aanwezig" }),
  leerling("3", "Chloë van Dijk", "Groep 7B", "g1", { r1: "aanwezig", r2: "afwezig" }),
  leerling("4", "Daan Hoekstra", "Groep 7B", "g1", { r1: "afwezig", r2: "aanwezig" }),
  leerling("5", "Elif Yıldız", "Groep 8A", "g1", { r1: "aanwezig" }),
  leerling("6", "Finn Mulder", "Groep 8A", "g1", { r1: "aanwezig", r2: "aanwezig" }),
  leerling("7", "Guusje van den Bosch-Hermanides", "Groep 8B", "g1", { r1: "aanwezig" }),
  leerling("8", "Hamza El Idrissi", "Groep 8B", "g1", { r1: "aanwezig" }),
  leerling("9", "Isa Verbeek", "Groep 7A", "g1", { r1: "aanwezig" }),
  leerling("10", "Jesse Koster", "Groep 7B", "g1", { r1: "aanwezig" }),
  leerling("11", "Lotte Smits", "Groep 7A", "g2", { r1: "aanwezig", r2: "aanwezig" }),
  leerling("12", "Mees Jacobs", "Groep 7B", "g2", { r1: "aanwezig" }),
  leerling("13", "Noor Haddou", "Groep 8A", "g2", { r1: "afwezig" }),
  leerling("14", "Olivier Peeters", "Groep 8B", "g2", { r1: "aanwezig" }),
  leerling("15", "Puck Willems", "Groep 7A", "p", {}),
  leerling("16", "Quinten Bakker", "Groep 8A", "p", {}),
  leerling("17", "Roos de Graaf", "Groep 8B", "p", {}),
];

const gegevens = {
  dag: {
    naam: "Cultuurdag",
    datumTekst: "vrijdag 12 juni",
    organisatie: "Scholengemeenschap De Rotonde",
    locatie: "Breda",
  },
  rondes,
  uitvoeringen,
  deelnemers,
} as unknown as LijstGegevens;

const indelingen = presentieIndelingen(gegevens);
const graffiti1 = indelingen.find((indeling) => indeling.naam === "Workshop Graffiti · Groep 1")!;

const geenActie = {
  tekenAf: async () => ({ ok: true as const, status: null }),
  rest: async () => ({ ok: true as const, aantal: 0 }),
  ververs: async () => null,
};

const DAG = {
  naam: "Cultuurdag",
  organisatie: "Scholengemeenschap De Rotonde",
  datum: "2027-06-12",
  datumTekst: "vr 12 jun 2027",
  locatie: "Breda",
};

function Telefoon({ id, tijd }: { id: string; tijd: string }) {
  return (
    <section data-stap id={id} className="min-h-dvh bg-surface-2">
      <header className="bg-ink">
        <div className="mx-auto flex w-full max-w-xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Zoals Logo met de portaalnaam; de harness laadt geen afbeeldingen via next/image. */}
          <span className="inline-flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="../public/brand/skool-workshop-logo-wit.png" alt="Skool Workshop" style={{ height: 26 }} />
            <span aria-hidden className="h-6 w-px bg-white/25" />
            <span className="font-display text-[13px] font-semibold uppercase leading-none tracking-[0.16em] text-white/70">
              SkoolPartner
            </span>
          </span>
          <span className="hidden font-display text-xs font-semibold uppercase tracking-[0.16em] text-accent sm:inline">
            Presentielijst
          </span>
        </div>
        <div className="h-1 bg-accent" />
      </header>
      <main className="mx-auto w-full max-w-xl px-4 py-4 sm:px-6 sm:py-6">
        <div className="mb-4">
          <p className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-accent-strong">
            Digitale presentielijst
          </p>
          <p className="text-sm font-semibold text-muted">{DAG.organisatie}</p>
          <h1 className="break-words text-[24px] leading-tight sm:text-[28px]">{graffiti1.naam}</h1>
          <p className="text-sm text-muted">Cultuurdag · {DAG.datumTekst} · Breda</p>
        </div>
        <PresentieLijst
          dag={DAG}
          indeling={graffiti1}
          nu={{ datum: DAG.datum, tijd: tijd }}
          acties={geenActie}
          opslagSleutel="harness"
        />
      </main>
    </section>
  );
}

const links = Object.fromEntries(
  indelingen.map((indeling, index) => [
    indeling.sleutel,
    {
      url: `https://mijn.skoolworkshop.nl/presentie/voorbeeld-${index + 1}-${"x".repeat(20)}`,
      verlooptOp: "2027-06-14T21:59:59Z",
    },
  ]),
);

export function Harness() {
  return (
    <>
      <Telefoon id="lijst" tijd="10:30" />
      <Telefoon id="lijst-klaar" tijd="09:30" />
      <section data-stap id="portaal" className="lg:grid lg:grid-cols-[268px_minmax(0,1fr)]">
        <aside className="hidden border-r border-line-soft bg-white px-5 py-6 lg:block">
          <SidebarNav toonInschrijvingen />
        </aside>
        <main className="mx-auto w-full max-w-[1100px] px-4 py-6 pb-28 sm:px-6 lg:px-10">
          <InschrijvingDetail
            dag={{
              id: "d1",
              naam: "Cultuurdag",
              datum: "2027-06-12",
              locatie: "Breda",
              status: "gesloten",
              bewaarTot: null,
              sluitOp: null,
            }}
            gegevens={gegevens}
            vandaag="2027-06-12"
            downloads={[
              { label: "Klassenlijsten (PDF)", href: "/bestand/klassen-pdf" },
              { label: "Workshoplijsten (PDF)", href: "/bestand/workshops-pdf" },
              { label: "Klassenlijsten (Excel)", href: "/bestand/klassen-xlsx" },
              { label: "Workshoplijsten (Excel)", href: "/bestand/workshops-xlsx" },
            ]}
            presentie={{ indelingen, links, linkBeheer: async () => undefined }}
          />
        </main>
        <div className="lg:hidden">
          <MobileNav toonInschrijvingen />
        </div>
      </section>
    </>
  );
}
