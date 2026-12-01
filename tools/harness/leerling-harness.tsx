import { InschrijfFlow, MailCodeKaart } from "@/components/inschrijven/inschrijf-flow";
import type { AanbodRonde, Bevestiging, PubliekeDag } from "@/lib/inschrijving/publiek";

/**
 * Visuele controle van de inschrijfpagina voor een leerling.
 *
 * Dit is het scherm dat op een telefoon in de pauze gebruikt wordt, dus
 * daarop wordt het ook gecontroleerd. De gegevens zijn verzonnen, maar wel de
 * lastige gevallen: een workshop die vol zit, een die je al in een andere
 * ronde doet, een ronde waarin niets voor jouw klas draait, een pauze, en een
 * workshop met een app die je vooraf moet installeren.
 */

function ronde(nummer: number, extra: Partial<AanbodRonde> = {}): AanbodRonde {
  return {
    id: `r${nummer}`,
    label: `Workshopronde ${nummer}`,
    begin: "09:15:00",
    eind: "10:15:00",
    pauze: false,
    keuze: null,
    mogelijkheden: [],
    ...extra,
  };
}

const rondes: AanbodRonde[] = [
  ronde(1, {
    mogelijkheden: [
      {
        id: "s1",
        workshopId: "w1",
        naam: "Workshop Ghetto Drums",
        label: null,
        ruimte: "Aula",
        vrij: 7,
        maximum: 25,
        alGekozen: false,
        gekozen: true,
      },
      {
        id: "s2",
        workshopId: "w2",
        naam: "Workshop DJ Skills",
        label: null,
        ruimte: "Lokaal 1.04",
        vrij: 0,
        maximum: 15,
        alGekozen: false,
        gekozen: false,
      },
      {
        id: "s3",
        workshopId: "w3",
        naam: "Workshop Hiphop",
        label: "Groep B",
        ruimte: "Danszaal",
        vrij: 12,
        maximum: 30,
        alGekozen: false,
        gekozen: false,
      },
    ],
  }),
  ronde(2, {
    label: "Pauze",
    begin: "10:15:00",
    eind: "10:45:00",
    pauze: true,
  }),
  ronde(3, {
    label: "Workshopronde 2",
    begin: "10:45:00",
    eind: "11:45:00",
    mogelijkheden: [
      {
        id: "s4",
        workshopId: "w1",
        naam: "Workshop Ghetto Drums",
        label: null,
        ruimte: "Aula",
        vrij: 9,
        maximum: 25,
        alGekozen: true,
        gekozen: false,
      },
      {
        id: "s5",
        workshopId: "w4",
        naam: "Workshop Vloggen",
        label: null,
        ruimte: "Lokaal 2.11",
        vrij: 3,
        maximum: 20,
        alGekozen: false,
        gekozen: false,
      },
    ],
  }),
  ronde(4, { label: "Workshopronde 3", begin: "13:00:00", eind: "14:00:00", mogelijkheden: [] }),
];

const bevestiging: Bevestiging = {
  deelnemer: "Lissa van der Velde",
  groep: "1 HAVO",
  organisatie: "Scholengemeenschap De Rotonde",
  dagNaam: "Cultuurdag",
  datum: "2027-05-31",
  locatie: "Breda",
  openRondes: 1,
  rondes: [
    {
      label: "Workshopronde 1",
      begin: "09:15:00",
      eind: "10:15:00",
      pauze: false,
      workshop: "Workshop Ghetto Drums",
      uitvoering: null,
      ruimte: "Aula",
      docent: "Dathen",
      app: null,
      spullen: null,
    },
    {
      label: "Pauze",
      begin: "10:15:00",
      eind: "10:45:00",
      pauze: true,
      workshop: null,
      uitvoering: null,
      ruimte: null,
      docent: null,
      app: null,
      spullen: null,
    },
    {
      label: "Workshopronde 2",
      begin: "10:45:00",
      eind: "11:45:00",
      pauze: false,
      workshop: "Workshop Vloggen",
      uitvoering: null,
      ruimte: "Lokaal 2.11",
      docent: "Iris",
      app: {
        naam: "CapCut",
        android: "https://play.google.com/store/apps/details?id=com.lemon.lvoverseas",
        ios: "https://apps.apple.com/nl/app/capcut-video-editor/id1500855883",
        web: null,
        uitleg: "Installeer de app voor de workshop begint en maak een account aan.",
      },
      spullen: "Een koptelefoon of oordopjes",
    },
    {
      label: "Workshopronde 3",
      begin: "13:00:00",
      eind: "14:00:00",
      pauze: false,
      workshop: null,
      uitvoering: null,
      ruimte: null,
      docent: null,
      app: null,
      spullen: null,
    },
  ],
};

/** De dag zoals een leerling hem binnenkomt: met een eigen code. */
const dag: PubliekeDag = {
  id: "dag-1",
  naam: "Cultuurdag",
  datum: "2027-05-31",
  locatie: "Breda",
  organisatieNaam: "Scholengemeenschap De Rotonde",
  audience: "school",
  open: true,
  reden: null,
  rondes: rondes.map((regel) => ({
    id: regel.id,
    label: regel.label,
    begin: regel.begin,
    eind: regel.eind,
    pauze: regel.pauze,
  })),
  groepen: [
    { id: "g1", naam: "1 HAVO" },
    { id: "g2", naam: "2 VWO" },
  ],
  toegangswijze: "code",
  gedeeldeCodeNodig: true,
  codeModus: true,
};

/** Een leerling die alles heeft gekozen: dan wordt Bevestigen actief. */
const rondesKlaar: AanbodRonde[] = rondes.map((regel) =>
  regel.id === "r3"
    ? {
        ...regel,
        mogelijkheden: regel.mogelijkheden.map((optie) => ({ ...optie, gekozen: optie.id === "s5" })),
      }
    : regel.id === "r4"
      ? {
          ...regel,
          mogelijkheden: [
            {
              id: "s6",
              workshopId: "w3",
              naam: "Workshop Hiphop",
              label: null,
              ruimte: "Danszaal",
              vrij: 4,
              maximum: 30,
              alGekozen: false,
              gekozen: true,
            },
          ],
        }
      : regel,
);

const bevestigingKlaar: Bevestiging = {
  ...bevestiging,
  openRondes: 0,
  rondes: bevestiging.rondes.map((regel) =>
    regel.label === "Workshopronde 3" ? { ...regel, workshop: "Workshop Hiphop", ruimte: "Danszaal" } : regel,
  ),
};

const slug = "cultuurdag-2027-05-31-a71f3c9d";

function Pagina({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <div id={id} data-stap className="min-h-dvh bg-surface-2">
      <header className="bg-ink">
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="../public/brand/skool-workshop-logo-wit.png" alt="Skool Workshop" style={{ height: 26 }} />
          <span className="font-display text-xs font-semibold uppercase tracking-[0.16em] text-accent">
            Inschrijven
          </span>
        </div>
        <div className="h-1 bg-accent" />
      </header>
      <main className="mx-auto w-full max-w-2xl px-4 py-4 sm:px-6 sm:py-6">
        <div className="mb-4">
          <p className="font-display text-xs font-semibold uppercase tracking-[0.12em] text-accent-strong">
            Scholengemeenschap De Rotonde
          </p>
          <h1 className="text-[26px] leading-tight sm:text-[30px]">Cultuurdag</h1>
          <p className="text-sm text-muted">31 mei 2027 · Breda</p>
        </div>
        {children}
      </main>
    </div>
  );
}

const naamDag: PubliekeDag = { ...dag, toegangswijze: "naam", codeModus: false };

export function Harness() {
  return (
    <>
      <Pagina id="poort">
        <InschrijfFlow slug={slug} dag={naamDag} />
      </Pagina>

      <Pagina id="wie">
        <InschrijfFlow slug={slug} dag={naamDag} beginStap="wie" />
      </Pagina>

      <Pagina id="schoolmail">
        <InschrijfFlow slug={slug} dag={{ ...naamDag, toegangswijze: "schoolmail" }} beginStap="wie" />
      </Pagina>

      <Pagina id="mailcode">
        <MailCodeKaart
          adres="li••••••@scholengemeenschap-de-rotonde.test"
          code="12"
          melding="Die code klopt niet. Kijk de mail nog een keer na."
          onCode={() => {}}
          onVerder={() => {}}
          onNogmaals={() => {}}
          onAnder={() => {}}
        />
      </Pagina>

      <Pagina id="kiezen">
        <InschrijfFlow
          slug={slug}
          dag={naamDag}
          beginStap="kiezen"
          voorbeeld={{
            naam: "Lissa van der Velde",
            groep: "1 HAVO",
            email: "lissa@voorbeeld.test",
            stand: { aanbod: rondes, bevestiging },
          }}
        />
      </Pagina>

      <Pagina id="kiezen-klaar">
        <InschrijfFlow
          slug={slug}
          dag={naamDag}
          beginStap="kiezen"
          voorbeeld={{
            naam: "Lissa van der Velde",
            groep: "1 HAVO",
            email: "lissa@voorbeeld.test",
            stand: { aanbod: rondesKlaar, bevestiging: bevestigingKlaar },
          }}
        />
      </Pagina>

      <Pagina id="klaar">
        <InschrijfFlow
          slug={slug}
          dag={naamDag}
          beginStap="klaar"
          voorbeeld={{
            naam: "Lissa van der Velde",
            groep: "1 HAVO",
            email: "lissa@voorbeeld.test",
            stand: { aanbod: rondesKlaar, bevestiging: bevestigingKlaar },
            klaar: { adres: "lissa@voorbeeld.test", mail: "verstuurd" },
          }}
        />
      </Pagina>
    </>
  );
}
