import { cellenVan, type Aanwezigheid, type RondeCel } from "@/lib/inschrijving/cellen";
import { toonCode } from "@/lib/inschrijving/codes";
import { LOGO_JPEG } from "@/lib/inschrijving/logo-jpeg";
import { maakPdf, type PdfBlok, type PdfLogo, type PdfMarkering } from "@/lib/inschrijving/pdf-maken";
import { maakXlsx, type XlsxBlad, type XlsxKleurCel } from "@/lib/inschrijving/xlsx-maken";

export { cellenVan, type Aanwezigheid, type RondeCel };

/**
 * De lijsten die de school krijgt.
 *
 * TWEE SOORTEN, ZOALS ALTIJD
 *
 *   Klassenlijsten: per klas alle leerlingen met hun workshop per ronde. Die
 *   gaan naar de mentor en op het prikbord.
 *
 *   Workshoplijsten: per ronde en per workshop wie er komt. Die liggen bij de
 *   workshopdocent in het lokaal.
 *
 *   Precies de twee bestanden die jullie al jaren mailden, met dezelfde
 *   tabbladen onderin. Wat erbij komt is dat ze kloppen op het moment dat je
 *   op de knop drukt.
 *
 * BOVENAAN STAAT WAAR HET OVER GAAT
 *
 *   Schoolnaam, datum en de ronde met zijn tijd. Een losgeraakt vel moet
 *   terug te leggen zijn, en een lijst van vorig jaar moet je kunnen
 *   herkennen.
 *
 * DIT REKENT ALLEEN
 *
 *   Geen database. Daardoor te testen met een verzonnen cultuurdag, en
 *   daardoor maken de Excel- en de PDF-versie gegarandeerd dezelfde lijst.
 */

export interface LijstDag {
  naam: string;
  datumTekst: string;
  organisatie: string;
  locatie: string | null;
}

export interface LijstRonde {
  id: string;
  label: string;
  tijd: string;
  pauze: boolean;
  /** Begin en einde als uu:mm. Voor de presentielijst: welke ronde is nu bezig. */
  begin?: string;
  eind?: string;
}

export interface LijstUitvoering {
  id: string;
  rondeId: string;
  /** De workshop. Met het label samen de workshopindeling voor de presentielink. */
  workshopId?: string;
  workshopNaam: string;
  label: string | null;
  ruimte: string | null;
  docent: string | null;
  maximum: number;
}

export interface LijstDeelnemer {
  id: string;
  naam: string;
  groepNaam: string;
  vrijgesteld: boolean;
  /** Per ronde de uitvoering waar deze deelnemer in zit. */
  keuzes: Record<string, string>;
  /** De persoonlijke inschrijfcode. Alleen gevuld voor de codelijst. */
  code?: string | null;
  /**
   * De digitale aanwezigheid per ronde, met de uitvoering waarin is
   * afgetekend. Geldt alleen zolang de leerling nog in die uitvoering zit.
   */
  aanwezigheid?: Record<string, { status: Aanwezigheid; sessieId: string }>;
}

/**
 * Is deze leerling in deze ronde digitaal afgetekend? Alleen als dat in de
 * uitvoering was waar hij nu in zit: wie daarna is verplaatst, staat op de
 * nieuwe lijst gewoon open.
 */
export function aanwezigheidVan(deelnemer: LijstDeelnemer, rondeId: string): Aanwezigheid | null {
  const rij = deelnemer.aanwezigheid?.[rondeId];
  if (!rij) return null;
  return rij.sessieId === deelnemer.keuzes[rondeId] ? rij.status : null;
}

export interface LijstGegevens {
  dag: LijstDag;
  rondes: LijstRonde[];
  uitvoeringen: LijstUitvoering[];
  deelnemers: LijstDeelnemer[];
}

function opNaam(a: { naam: string }, b: { naam: string }): number {
  return a.naam.localeCompare(b.naam, "nl");
}

function volledigeNaam(uitvoering: LijstUitvoering): string {
  return uitvoering.label ? `${uitvoering.workshopNaam} · ${uitvoering.label}` : uitvoering.workshopNaam;
}

export interface KlasLijst {
  klas: string;
  rondes: LijstRonde[];
  regels: { naam: string; perRonde: string[]; cellen?: RondeCel[]; vrijgesteld: boolean }[];
}

export function klassenLijsten(gegevens: LijstGegevens): KlasLijst[] {
  const uitvoeringen = new Map(gegevens.uitvoeringen.map((uitvoering) => [uitvoering.id, uitvoering]));
  const klassen = [...new Set(gegevens.deelnemers.map((deelnemer) => deelnemer.groepNaam))].sort((a, b) =>
    a.localeCompare(b, "nl", { numeric: true }),
  );

  // Pauzes horen niet op de lijst: daar valt niets in te delen.
  const rondes = gegevens.rondes.filter((ronde) => !ronde.pauze);

  return klassen.map((klas) => ({
    klas,
    rondes,
    regels: gegevens.deelnemers
      .filter((deelnemer) => deelnemer.groepNaam === klas)
      .sort(opNaam)
      .map((deelnemer) => ({
        naam: deelnemer.naam,
        vrijgesteld: deelnemer.vrijgesteld,
        cellen: rondes.map((ronde): RondeCel => {
          if (deelnemer.vrijgesteld) return { soort: "vrijgesteld", workshop: "Vrijgesteld", ruimte: null };
          const uitvoering = uitvoeringen.get(deelnemer.keuzes[ronde.id] ?? "");
          if (!uitvoering) return { soort: "open", workshop: null, ruimte: null };
          return {
            soort: "workshop",
            workshop: volledigeNaam(uitvoering),
            ruimte: uitvoering.ruimte,
            aanwezig: aanwezigheidVan(deelnemer, ronde.id),
          };
        }),
        perRonde: rondes.map((ronde) => {
          if (deelnemer.vrijgesteld) return "Vrijgesteld";
          const uitvoering = uitvoeringen.get(deelnemer.keuzes[ronde.id] ?? "");
          if (!uitvoering) return "Nog niet ingedeeld";
          return uitvoering.ruimte
            ? `${volledigeNaam(uitvoering)} (${uitvoering.ruimte})`
            : volledigeNaam(uitvoering);
        }),
      })),
  }));
}

export interface CodeLijst {
  klas: string;
  regels: { naam: string; code: string; vrijgesteld: boolean }[];
}

/**
 * De uitdeellijst met de persoonlijke codes.
 *
 * Deze gaat naar de mentor en verder niemand. Daarom staat hij apart: de
 * klassenlijst met de indeling erop mag rondgaan, deze niet. Per klas een
 * eigen blad of pagina, zodat de mentor alleen zijn eigen klas in handen
 * krijgt.
 */
export function codeLijsten(gegevens: LijstGegevens): CodeLijst[] {
  const klassen = [...new Set(gegevens.deelnemers.map((deelnemer) => deelnemer.groepNaam))].sort((a, b) =>
    a.localeCompare(b, "nl", { numeric: true }),
  );

  return klassen.map((klas) => ({
    klas,
    regels: gegevens.deelnemers
      .filter((deelnemer) => deelnemer.groepNaam === klas)
      .sort(opNaam)
      .map((deelnemer) => ({
        naam: deelnemer.naam,
        code: deelnemer.code ? toonCode(deelnemer.code) : "",
        vrijgesteld: deelnemer.vrijgesteld,
      })),
  }));
}

export interface WorkshopLijst {
  /** De uitvoering. */
  id?: string;
  rondeLabel: string;
  tijd: string;
  workshop: string;
  ruimte: string | null;
  docent: string | null;
  maximum: number;
  deelnemers: { naam: string; klas: string; aanwezig?: Aanwezigheid | null }[];
}

export function workshopLijsten(gegevens: LijstGegevens): WorkshopLijst[] {
  const perSessie = new Map<string, { naam: string; klas: string; aanwezig: Aanwezigheid | null }[]>();
  for (const deelnemer of gegevens.deelnemers) {
    if (deelnemer.vrijgesteld) continue;
    for (const [rondeId, sessieId] of Object.entries(deelnemer.keuzes)) {
      const lijst = perSessie.get(sessieId);
      const regel = { naam: deelnemer.naam, klas: deelnemer.groepNaam, aanwezig: aanwezigheidVan(deelnemer, rondeId) };
      if (lijst) lijst.push(regel);
      else perSessie.set(sessieId, [regel]);
    }
  }

  const rondes = new Map(gegevens.rondes.map((ronde) => [ronde.id, ronde]));
  const volgorde = new Map(gegevens.rondes.map((ronde, index) => [ronde.id, index]));

  return [...gegevens.uitvoeringen]
    .sort(
      (a, b) =>
        (volgorde.get(a.rondeId) ?? 99) - (volgorde.get(b.rondeId) ?? 99) ||
        volledigeNaam(a).localeCompare(volledigeNaam(b), "nl"),
    )
    .map((uitvoering) => {
      const ronde = rondes.get(uitvoering.rondeId);
      return {
        id: uitvoering.id,
        rondeLabel: ronde?.label ?? "",
        tijd: ronde?.tijd ?? "",
        workshop: volledigeNaam(uitvoering),
        ruimte: uitvoering.ruimte,
        docent: uitvoering.docent,
        maximum: uitvoering.maximum,
        deelnemers: (perSessie.get(uitvoering.id) ?? []).sort(opNaam),
      };
    });
}

export interface Ontbrekend {
  nietIngedeeld: { naam: string; klas: string; rondes: string[] }[];
  vrijgesteld: { naam: string; klas: string }[];
  teVol: { workshop: string; ronde: string; aantal: number; maximum: number }[];
  leeg: { workshop: string; ronde: string }[];
}

/**
 * Wat er nog niet klopt.
 *
 * Dit is het lijstje waarmee je op maandagochtend begint, zoals de school het
 * vroeger zelf in het geel in de Excel zette: wie heeft zich niet
 * ingeschreven, wie doet niet mee, en zit er ergens iets scheef.
 */
export function ontbrekendOverzicht(gegevens: LijstGegevens): Ontbrekend {
  const rondes = gegevens.rondes.filter((ronde) => !ronde.pauze);
  const rondeLabel = new Map(gegevens.rondes.map((ronde) => [ronde.id, ronde.label]));

  const nietIngedeeld = gegevens.deelnemers
    .filter((deelnemer) => !deelnemer.vrijgesteld)
    .map((deelnemer) => ({
      naam: deelnemer.naam,
      klas: deelnemer.groepNaam,
      rondes: rondes.filter((ronde) => !deelnemer.keuzes[ronde.id]).map((ronde) => ronde.label),
    }))
    .filter((regel) => regel.rondes.length > 0)
    .sort((a, b) => a.klas.localeCompare(b.klas, "nl", { numeric: true }) || opNaam(a, b));

  const vrijgesteld = gegevens.deelnemers
    .filter((deelnemer) => deelnemer.vrijgesteld)
    .map((deelnemer) => ({ naam: deelnemer.naam, klas: deelnemer.groepNaam }))
    .sort((a, b) => a.klas.localeCompare(b.klas, "nl", { numeric: true }) || opNaam(a, b));

  const aantallen = new Map<string, number>();
  for (const deelnemer of gegevens.deelnemers) {
    if (deelnemer.vrijgesteld) continue;
    for (const sessieId of Object.values(deelnemer.keuzes)) {
      aantallen.set(sessieId, (aantallen.get(sessieId) ?? 0) + 1);
    }
  }

  const teVol: Ontbrekend["teVol"] = [];
  const leeg: Ontbrekend["leeg"] = [];
  for (const uitvoering of gegevens.uitvoeringen) {
    const aantal = aantallen.get(uitvoering.id) ?? 0;
    const ronde = rondeLabel.get(uitvoering.rondeId) ?? "";
    if (aantal > uitvoering.maximum) {
      teVol.push({ workshop: volledigeNaam(uitvoering), ronde, aantal, maximum: uitvoering.maximum });
    }
    if (aantal === 0) leeg.push({ workshop: volledigeNaam(uitvoering), ronde });
  }

  return { nietIngedeeld, vrijgesteld, teVol, leeg };
}


// -----------------------------------------------------------------------------
// Dezelfde lijsten als bestand
// -----------------------------------------------------------------------------

/**
 * Een rij voor de klassenlijst als bestand. Wie nog niets heeft gekozen,
 * krijgt een leeg vak: dat leest rustiger dan een lijst vol "Nog niet
 * ingedeeld", en wie wel is ingedeeld valt zo meteen op.
 */
function bestandsRij(regel: KlasLijst["regels"][number]): (string | XlsxKleurCel)[] {
  const cellen = cellenVan(regel);
  return [
    regel.naam,
    ...regel.perRonde.map((tekst, index) => {
      if (tekst === "Nog niet ingedeeld") return "";
      const aanwezig = cellen[index]?.aanwezig;
      return aanwezig ? excelMerk(aanwezig, tekst) : tekst;
    }),
  ];
}

/**
 * Digitaal afgetekend in Excel: het teken voorop, zodat het ook zwart-wit te
 * zien is, en de cel groen of rood. Niet afgetekend blijft gewone tekst.
 */
function excelMerk(aanwezig: Aanwezigheid, tekst: string): XlsxKleurCel {
  return aanwezig === "aanwezig"
    ? { tekst: `${VINKJE} ${tekst}`, kleur: "groen" }
    : { tekst: `${KRUISJE} ${tekst}`, kleur: "rood" };
}

function kopregel(dag: LijstDag): string {
  return [dag.organisatie, dag.naam, dag.datumTekst, dag.locatie].filter(Boolean).join(" · ");
}

export function klassenXlsx(gegevens: LijstGegevens): Uint8Array {
  const lijsten = klassenLijsten(gegevens);

  const bladen: XlsxBlad[] = lijsten.map((lijst) => ({
    naam: lijst.klas,
    breedtes: [30, ...lijst.rondes.map(() => 34)],
    kopRij: 3,
    liggend: lijst.rondes.length > 2,
    rijen: [
      [kopregel(gegevens.dag)],
      [`Klas ${lijst.klas}`],
      [],
      ["Leerling", ...lijst.rondes.map((ronde) => `${ronde.label} (${ronde.tijd})`)],
      ...lijst.regels.map(bestandsRij),
    ],
  }));

  return maakXlsx(bladen.length > 0 ? bladen : [{ naam: "Leeg", rijen: [["Nog geen klassen"]] }]);
}

export function workshopsXlsx(gegevens: LijstGegevens): Uint8Array {
  const lijsten = workshopLijsten(gegevens);

  const bladen: XlsxBlad[] = lijsten.map((lijst) => ({
    naam: `${lijst.rondeLabel} ${lijst.workshop}`,
    breedtes: [6, 34, 18, 11],
    kopRij: 5,
    rijen: [
      [kopregel(gegevens.dag)],
      [`${lijst.rondeLabel} · ${lijst.tijd} · ${lijst.workshop}`],
      [
        [lijst.ruimte ? `Ruimte: ${lijst.ruimte}` : null, lijst.docent ? `Docent: ${lijst.docent}` : null]
          .filter(Boolean)
          .join(" · "),
      ],
      [`Totaal: ${lijst.deelnemers.length} van ${lijst.maximum} plaatsen`],
      [],
      ["Nr", "Leerling", "Klas", "Aanwezig"],
      ...lijst.deelnemers.map((deelnemer, index) => [
        index + 1,
        deelnemer.naam,
        deelnemer.klas,
        deelnemer.aanwezig ? excelMerk(deelnemer.aanwezig, deelnemer.aanwezig) : VAKJE,
      ]),
    ],
  }));

  return maakXlsx(bladen.length > 0 ? bladen : [{ naam: "Leeg", rijen: [["Nog geen workshops"]] }]);
}

export function klassenPdf(gegevens: LijstGegevens): Uint8Array {
  const lijsten = klassenLijsten(gegevens);
  const blokken: PdfBlok[] = [];

  lijsten.forEach((lijst, index) => {
    if (index > 0) blokken.push({ soort: "nieuwePagina" });
    blokken.push({ soort: "kop", tekst: `Klas ${lijst.klas}` });
    blokken.push({ soort: "regel", tekst: kopregel(gegevens.dag) });
    blokken.push({ soort: "ruimte" });

    const breedte = Math.floor((BREEDTE_TABEL - 150) / Math.max(lijst.rondes.length, 1));
    blokken.push({
      soort: "tabel",
      kolommen: [
        { titel: "Leerling", breedte: 150 },
        ...lijst.rondes.map((ronde) => ({ titel: `${ronde.label}\n${ronde.tijd}`, breedte })),
      ],
      // De workshop met het lokaal eronder, in grijs. Wie nog niets heeft, krijgt een leeg vak.
      rijen: lijst.regels.map((regel) => [
        regel.naam,
        ...cellenVan(regel).map((cel) =>
          cel.soort === "open" ? "" : cel.ruimte ? `${cel.workshop}\n${cel.ruimte}` : (cel.workshop ?? ""),
        ),
      ]),
      // Digitaal afgetekend: een vinkje of kruisje voor de workshop.
      markeringen: lijst.regels.map((regel): (PdfMarkering | null)[] => [
        null,
        ...cellenVan(regel).map((cel) => cel.aanwezig ?? null),
      ]),
    });
  });

  return maakPdf({
    titel: `Klassenlijsten · ${gegevens.dag.organisatie}`,
    voettekst: kopregel(gegevens.dag),
    blokken,
    logo: logo(),
  });
}

export function workshopsPdf(gegevens: LijstGegevens): Uint8Array {
  const lijsten = workshopLijsten(gegevens);
  const blokken: PdfBlok[] = [];

  lijsten.forEach((lijst, index) => {
    if (index > 0) blokken.push({ soort: "nieuwePagina" });
    blokken.push({ soort: "kop", tekst: `${lijst.rondeLabel} · ${lijst.workshop}` });
    // Label en waarde in twee kolommen, zodat alle waarden recht onder elkaar staan.
    blokken.push({
      soort: "gegevens",
      rijen: [
        ["Tijd:", lijst.tijd],
        ...(lijst.ruimte ? [["Ruimte:", lijst.ruimte] as [string, string]] : []),
        ...(lijst.docent ? [["Docent:", lijst.docent] as [string, string]] : []),
        ["Totaal:", `${lijst.deelnemers.length} van ${lijst.maximum} plaatsen`],
      ],
      vetLaatste: true,
    });
    blokken.push({ soort: "ruimte" });
    blokken.push({
      soort: "tabel",
      // Ruimere regels en een vakje per leerling: de docent vinkt hier met
      // de hand af wie er is.
      regelhoogte: 19,
      kolommen: [
        { titel: "Nr", breedte: 28 },
        { titel: "Leerling", breedte: 250 },
        { titel: "Klas", breedte: 130 },
        { titel: "Aanwezig", breedte: 60, vakje: true },
      ],
      rijen: lijst.deelnemers.map((deelnemer, nummer) => [String(nummer + 1), deelnemer.naam, deelnemer.klas, ""]),
      // Digitaal afgetekend: het vakje is al ingevuld. Anders blijft het leeg.
      markeringen: lijst.deelnemers.map((deelnemer): (PdfMarkering | null)[] => [null, null, null, deelnemer.aanwezig ?? null]),
    });
  });

  return maakPdf({
    titel: `Workshoplijsten · ${gegevens.dag.organisatie}`,
    voettekst: kopregel(gegevens.dag),
    blokken,
    logo: logo(),
  });
}

export function codesXlsx(gegevens: LijstGegevens): Uint8Array {
  const lijsten = codeLijsten(gegevens);

  const bladen: XlsxBlad[] = lijsten.map((lijst) => ({
    naam: lijst.klas,
    breedtes: [30, 16, 16],
    kopRij: 4,
    rijen: [
      [kopregel(gegevens.dag)],
      [`Klas ${lijst.klas} · persoonlijke inschrijfcodes`],
      ["Geef iedere leerling alleen zijn eigen code. Met deze code kan hij zijn eigen workshops kiezen."],
      [],
      ["Leerling", "Code", "Bijzonderheid"],
      ...lijst.regels.map((regel) => [regel.naam, regel.code, regel.vrijgesteld ? "Vrijgesteld" : ""]),
    ],
  }));

  return maakXlsx(bladen.length > 0 ? bladen : [{ naam: "Leeg", rijen: [["Nog geen leerlingen"]] }]);
}

export function codesPdf(gegevens: LijstGegevens): Uint8Array {
  const lijsten = codeLijsten(gegevens);
  const blokken: PdfBlok[] = [];

  lijsten.forEach((lijst, index) => {
    if (index > 0) blokken.push({ soort: "nieuwePagina" });
    blokken.push({ soort: "kop", tekst: `Klas ${lijst.klas} · inschrijfcodes` });
    blokken.push({ soort: "regel", tekst: kopregel(gegevens.dag) });
    blokken.push({
      soort: "regel",
      tekst: "Geef iedere leerling alleen zijn eigen code.",
      vet: true,
    });
    blokken.push({ soort: "ruimte" });
    blokken.push({
      soort: "tabel",
      kolommen: [
        { titel: "Leerling", breedte: 220 },
        { titel: "Code", breedte: 110 },
        { titel: "Bijzonderheid", breedte: 120 },
      ],
      rijen: lijst.regels.map((regel) => [regel.naam, regel.code, regel.vrijgesteld ? "Vrijgesteld" : ""]),
    });
  });

  return maakPdf({
    titel: `Inschrijfcodes · ${gegevens.dag.organisatie}`,
    voettekst: kopregel(gegevens.dag),
    blokken,
  });
}

/** Een leeg vakje om af te vinken, in de Excel-versie. */
const VAKJE = "\u2610";
const VINKJE = "\u2713";
const KRUISJE = "\u2717";

/** Het logo voor bovenaan de lijsten. Eén keer omgezet, daarna hergebruikt. */
let logoCache: PdfLogo | null = null;
function logo(): PdfLogo {
  if (!logoCache) {
    const binair = atob(LOGO_JPEG.base64);
    const data = new Uint8Array(binair.length);
    for (let i = 0; i < binair.length; i += 1) data[i] = binair.charCodeAt(i);
    logoCache = { data, breedte: LOGO_JPEG.breedte, hoogte: LOGO_JPEG.hoogte };
  }
  return logoCache;
}

/** De breedte die een tabel op een A4 met marges overhoudt. */
const BREEDTE_TABEL = 499;

/** Een bestandsnaam zoals jullie hem altijd gebruikten. */
export function bestandsnaam(
  dag: LijstDag,
  soort: "Klassenlijsten" | "Workshoplijsten" | "Inschrijfcodes",
  extensie: string,
): string {
  const schoon = dag.organisatie.replace(/[\\/:*?"<>|]/g, "").trim() || "School";
  return `${schoon} - ${soort}.${extensie}`;
}
