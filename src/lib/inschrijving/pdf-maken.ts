/**
 * Een PDF maken, zonder extra pakket.
 *
 * WAARVOOR
 *
 *   Lijsten om te printen en op te hangen, en de persoonlijke planning van een
 *   leerling. Geen opmaakwonder: een kop, wat regels en een tabel die netjes
 *   over pagina's doorloopt met de kopregel erboven.
 *
 * HOE HET GETEST WORDT
 *
 *   Met de lezer ernaast. De test maakt een PDF, leest hem terug met
 *   leesPdf() en kijkt of de tekst er staat. Zo kan er geen bestand uitkomen
 *   dat alleen op het eerste gezicht goed lijkt.
 *
 * LETTERS
 *
 *   Helvetica en Helvetica-Bold, de twee die in elke PDF-lezer ingebouwd
 *   zitten. Daardoor hoeft er geen lettertype mee in het bestand en blijft
 *   een lijst van 200 namen een bestand van een paar tientallen kilobytes.
 *   Tekens buiten WinAnsi, zoals een emoji in een naam, worden vervangen door
 *   een vraagteken in plaats van het bestand stuk te maken.
 */

export interface PdfKolom {
  titel: string;
  breedte: number;
  /** Een leeg vakje om af te vinken, bijvoorbeeld voor aanwezigheid. */
  vakje?: boolean;
}

/** Digitaal afgetekend: een groen vinkje of een rood kruisje, ook zwart-wit herkenbaar. */
export type PdfMarkering = "aanwezig" | "afwezig";

export type PdfBlok =
  | { soort: "kop"; tekst: string }
  | { soort: "subkop"; tekst: string }
  | { soort: "regel"; tekst: string; vet?: boolean }
  /**
   * Gegevens als label en waarde, met alle waarden recht onder elkaar:
   * "Tijd:    09:15 tot 10:15", "Ruimte:  Aula".
   */
  | { soort: "gegevens"; rijen: [string, string][]; vetLaatste?: boolean }
  | {
      soort: "tabel";
      kolommen: PdfKolom[];
      rijen: string[][];
      /** Hoger dan standaard als er met de hand in geschreven of afgevinkt wordt. */
      regelhoogte?: number;
      /**
       * Per rij en kolom een vinkje of kruisje. In een kolom met vakjes komt
       * het in het vakje; in een tekstkolom staat het klein voor de tekst.
       * Leeg betekent: niets, zoals altijd.
       */
      markeringen?: (PdfMarkering | null | undefined)[][];
    }
  | { soort: "ruimte"; hoogte?: number }
  | { soort: "nieuwePagina" };

export interface PdfLogo {
  /** Een JPEG. Die neemt een PDF ongewijzigd over. */
  data: Uint8Array;
  breedte: number;
  hoogte: number;
}

export interface PdfOpties {
  titel: string;
  /** Komt onderaan elke pagina te staan, met het paginanummer erachter. */
  voettekst?: string;
  blokken: PdfBlok[];
  /**
   * De huisstijl van Skool Workshop: het logo bovenaan elke pagina, een oranje
   * streep eronder en een oranje kopregel in tabellen.
   */
  logo?: PdfLogo | null;
}

/** Het oranje van Skool Workshop, #F49700, als RGB tussen 0 en 1. */
const ORANJE = "0.957 0.592 0";
/** Het lichte oranje onder een kopregel, #FFF1DC. */
const ORANJE_LICHT = "1 0.945 0.863";

const BREEDTE = 595.28;
const HOOGTE = 841.89;
const MARGE = 48;
const ONDERGRENS = 60;

/** De tekens die WinAnsi op een andere plek heeft staan dan Latin-1. */
const WINANSI_OMGEKEERD: Record<string, number> = {
  "€": 0x80,
  "‚": 0x82,
  "ƒ": 0x83,
  "„": 0x84,
  "…": 0x85,
  "†": 0x86,
  "‡": 0x87,
  "ˆ": 0x88,
  "‰": 0x89,
  "Š": 0x8a,
  "‹": 0x8b,
  "Œ": 0x8c,
  "Ž": 0x8e,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
  "•": 0x95,
  "–": 0x96,
  "—": 0x97,
  "˜": 0x98,
  "™": 0x99,
  "š": 0x9a,
  "›": 0x9b,
  "œ": 0x9c,
  "ž": 0x9e,
  "Ÿ": 0x9f,
};

/** Tekst naar bytes zoals een PDF-lezer ze verwacht, met ontsnapping erbij. */
function pdfTekst(ruw: string): string {
  let uit = "";
  for (const teken of ruw ?? "") {
    let code = WINANSI_OMGEKEERD[teken] ?? teken.codePointAt(0) ?? 63;
    if (code > 0xff) code = 63; // vraagteken
    if (code === 40 || code === 41 || code === 92) uit += `\\${String.fromCharCode(code)}`;
    else if (code < 32 || code > 126) uit += `\\${code.toString(8).padStart(3, "0")}`;
    else uit += String.fromCharCode(code);
  }
  return uit;
}

/**
 * Hoe breed een stuk tekst ongeveer wordt.
 *
 * Geen echte lettertabel: Helvetica is gemiddeld ongeveer een halve puntgrootte
 * per teken, en voor het afkappen van een kolom is dat nauwkeurig genoeg. Het
 * gaat om namen in een lijst, niet om drukwerk op de millimeter.
 */
function breedteVan(tekst: string, grootte: number): number {
  return tekst.length * grootte * 0.5;
}

function kortAf(tekst: string, breedte: number, grootte: number): string {
  const maximum = Math.max(1, Math.floor(breedte / (grootte * 0.5)));
  return tekst.length <= maximum ? tekst : `${tekst.slice(0, Math.max(1, maximum - 1))}…`;
}

/**
 * Breekt tekst af over meerdere regels die elk in de kolom passen. Een woord
 * dat op zichzelf al te lang is, wordt over regels verdeeld. Een \n in de
 * tekst begint altijd een nieuwe regel.
 */
function ombreek(tekst: string, breedte: number, grootte: number): string[] {
  const maximum = Math.max(4, Math.floor((breedte - 6) / (grootte * 0.5)));
  // Een harde regelovergang in de tekst blijft staan.
  const stukken = (tekst ?? "").split("\n");
  if (stukken.length > 1) return stukken.flatMap((stuk) => ombreek(stuk, breedte, grootte));
  const regels: string[] = [];
  let huidig = "";
  for (const los of (tekst ?? "").split(/\s+/).filter(Boolean)) {
    let woord = los;
    while (woord.length > maximum) {
      if (huidig) {
        regels.push(huidig);
        huidig = "";
      }
      regels.push(woord.slice(0, maximum));
      woord = woord.slice(maximum);
    }
    const kandidaat = huidig ? `${huidig} ${woord}` : woord;
    if (kandidaat.length <= maximum) huidig = kandidaat;
    else {
      regels.push(huidig);
      huidig = woord;
    }
  }
  if (huidig || regels.length === 0) regels.push(huidig);
  return regels;
}

interface Pagina {
  regels: string[];
}

/** Eén regel in een tabelcel, met de alinea waar hij uit komt. */
interface Celregel {
  tekst: string;
  alinea: number;
}

export function maakPdf(opties: PdfOpties): Uint8Array {
  const paginas: Pagina[] = [];
  let huidige: string[] = [];
  let y = HOOGTE - MARGE;

  const nieuwePagina = () => {
    if (huidige.length > 0) paginas.push({ regels: huidige });
    huidige = [];
    y = HOOGTE - MARGE;
  };

  const schrijf = (tekst: string, x: number, grootte: number, vet: boolean) => {
    huidige.push(
      `BT /${vet ? "F2" : "F1"} ${grootte} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${pdfTekst(tekst)}) Tj ET`,
    );
  };

  const ruimte = (hoogte: number) => {
    y -= hoogte;
    if (y < ONDERGRENS) nieuwePagina();
  };

  const huisstijl = Boolean(opties.logo);

  // De titel staat op elke pagina, zodat een losgeraakt vel nog te plaatsen is.
  // In de huisstijl staat het logo erboven met een oranje streep eronder.
  const titelOpPagina = () => {
    if (opties.logo) {
      const hoogte = 26;
      const breedte = (opties.logo.breedte / opties.logo.hoogte) * hoogte;
      const onder = y - hoogte + 6;
      huidige.push(`q ${breedte.toFixed(2)} 0 0 ${hoogte} ${MARGE} ${onder.toFixed(2)} cm /Im1 Do Q`);
      y = onder - 10;
      huidige.push(`q ${ORANJE} rg ${MARGE} ${y.toFixed(2)} ${(BREEDTE - 2 * MARGE).toFixed(2)} 3 re f Q`);
      y -= 20;
    }
    schrijf(opties.titel, MARGE, 14, true);
    y -= 22;
  };

  titelOpPagina();

  for (const blok of opties.blokken) {
    if (blok.soort === "nieuwePagina") {
      nieuwePagina();
      titelOpPagina();
      continue;
    }

    if (blok.soort === "ruimte") {
      ruimte(blok.hoogte ?? 10);
      continue;
    }

    if (blok.soort === "kop" || blok.soort === "subkop") {
      const grootte = blok.soort === "kop" ? 13 : 11;
      if (y < ONDERGRENS + 40) {
        nieuwePagina();
        titelOpPagina();
      }
      ruimte(6);
      // Een lange kop loopt door op een volgende regel, in plaats van over de
      // rand van het papier.
      const regels = ombreek(blok.tekst, BREEDTE - 2 * MARGE, grootte * 1.08);
      regels.forEach((regel, index) => {
        if (index > 0) ruimte(grootte + 3);
        schrijf(regel, MARGE, grootte, true);
      });
      ruimte(grootte + 6);
      continue;
    }

    if (blok.soort === "gegevens") {
      const labelBreedte = Math.max(...blok.rijen.map(([label]) => breedteVan(label, 10))) + 14;
      blok.rijen.forEach(([label, waarde], index) => {
        if (y < ONDERGRENS) {
          nieuwePagina();
          titelOpPagina();
        }
        const vet = Boolean(blok.vetLaatste && index === blok.rijen.length - 1);
        huidige.push(
          `q 0.4 g BT /F1 10 Tf 1 0 0 1 ${MARGE} ${y.toFixed(2)} Tm (${pdfTekst(label)}) Tj ET Q`,
        );
        const regels = ombreek(waarde, BREEDTE - 2 * MARGE - labelBreedte, 10);
        regels.forEach((regel, nummer) => {
          if (nummer > 0) ruimte(13);
          schrijf(regel, MARGE + labelBreedte, 10, vet);
        });
        ruimte(14);
      });
      continue;
    }

    if (blok.soort === "regel") {
      if (y < ONDERGRENS) {
        nieuwePagina();
        titelOpPagina();
      }
      schrijf(blok.tekst, MARGE, 10, blok.vet ?? false);
      ruimte(14);
      continue;
    }

    // Een tabel. De kopregel komt op elke pagina opnieuw. Tekst die niet in
    // een kolom past, loopt door op een volgende regel in plaats van afgekapt
    // te worden. De rij wordt dan zo hoog als nodig.
    const grootte = 9;
    const regelhoogte = blok.regelhoogte ?? 14;
    const lijnHoogte = grootte + 2.5;
    const tabelBreedte = blok.kolommen.reduce((som, kolom) => som + kolom.breedte, 0);

    // Waar de tekst van een regel visueel het midden heeft: iets boven de
    // basislijn, ongeveer de helft van de hoogte van een hoofdletter.
    const midden = grootte * 0.36;

    // De bovenkant van de volgende rij.
    let boven = y + grootte;

    // Een regel tekst. Een tweede alinea in een cel (na een \n), zoals het
    // lokaal onder de workshop of de tijd onder de ronde, staat in grijs en niet vet.
    const tekstOp = (regel: Celregel, x: number, basis: number, vet: boolean) => {
      const zacht = regel.alinea > 0;
      huidige.push(
        `${zacht ? "q 0.42 g " : ""}BT /${vet && !zacht ? "F2" : "F1"} ${grootte} Tf 1 0 0 1 ${x.toFixed(2)} ${basis.toFixed(2)} Tm (${pdfTekst(regel.tekst)}) Tj ET${zacht ? " Q" : ""}`,
      );
    };

    // Een vinkje of kruisje in een vak van `maat` punten, linksonder op (gx, gy).
    // Groen en rood voor wie in kleur afdrukt, en twee verschillende vormen
    // voor wie zwart-wit afdrukt.
    const teken = (markering: PdfMarkering, gx: number, gy: number, maat: number) => {
      const p = (fx: number, fy: number) => `${(gx + fx * maat).toFixed(2)} ${(gy + fy * maat).toFixed(2)}`;
      if (markering === "aanwezig") {
        huidige.push(`q 1.6 w 1 J 1 j 0.09 0.5 0.25 RG ${p(0.18, 0.5)} m ${p(0.42, 0.24)} l ${p(0.84, 0.8)} l S Q`);
      } else {
        huidige.push(
          `q 1.6 w 1 J 0.76 0.12 0.12 RG ${p(0.22, 0.22)} m ${p(0.78, 0.78)} l S ${p(0.22, 0.78)} m ${p(0.78, 0.22)} l S Q`,
        );
      }
    };
    const MARKERING_RUIMTE = 12;
    // Welke kolommen ergens een vinkje of kruisje hebben (niet de vakjes).
    const kolomMetMerk = blok.kolommen.map(
      (kolom, index) => !kolom.vakje && (blok.markeringen ?? []).some((rij) => Boolean(rij?.[index])),
    );

    /*
      Zet de cellen van een rij neer. Past alles op één regel, dan staat de
      tekst in het midden van de rij. Loopt een cel over meerdere regels, dan
      beginnen alle cellen bovenaan: zo staan naam, workshops en lokalen op
      dezelfde hoogte en leest de rij als één regel.
    */
    const tekenCellen = (
      cellen: Celregel[][],
      top: number,
      hoogte: number,
      vet: boolean,
      metVakjes: boolean,
      markering: (PdfMarkering | null | undefined)[] = [],
    ) => {
      const middenY = top - hoogte / 2;
      const meerRegels = cellen.some((regels) => regels.length > 1);
      let x = MARGE;
      for (const [index, kolom] of blok.kolommen.entries()) {
        if (kolom.vakje && metVakjes) {
          // Een leeg vakje van 10 bij 10: midden in de rij, of bovenaan bij een hoge rij.
          const vakY = meerRegels ? top - 15 : middenY - 5;
          huidige.push(`q 0.8 w 0.2 G ${(x + 2).toFixed(2)} ${vakY.toFixed(2)} 10 10 re S Q`);
          const merk = markering[index];
          if (merk) teken(merk, x + 2, vakY, 10);
        } else {
          const regels = cellen[index] ?? [];
          const eerste = meerRegels
            ? top - 4 - grootte * 0.82
            : middenY + ((regels.length - 1) * lijnHoogte) / 2 - midden;
          const merk = markering[index];
          // Staat er ergens in deze kolom een vinkje of kruisje, dan schuift
          // alle tekst in de kolom een stukje op. Zo blijven de workshops met
          // en zonder teken recht onder elkaar staan.
          if (merk) teken(merk, x, eerste - 1.5, 9);
          const tekstX = kolomMetMerk[index] ? x + MARKERING_RUIMTE : x;
          regels.forEach((regel, nummer) => tekstOp(regel, tekstX, eerste - nummer * lijnHoogte, vet));
        }
        x += kolom.breedte;
      }
    };

    const celRegels = (tekst: string, breedte: number): Celregel[] =>
      (tekst ?? "")
        .split("\n")
        .flatMap((alinea, nummer) => ombreek(alinea, breedte, grootte).map((regel) => ({ tekst: regel, alinea: nummer })))
        .filter((regel, index, alle) => regel.tekst !== "" || alle.length === 1);

    const kopregel = () => {
      const cellen = blok.kolommen.map((kolom) => celRegels(kolom.titel, kolom.breedte));
      const aantal = Math.max(1, ...cellen.map((regels) => regels.length));
      const hoogte = aantal * lijnHoogte + (huisstijl ? 8 : 6);
      if (huisstijl) {
        // Een licht oranje balk achter de kopregel, met een oranje lijn er direct onder.
        huidige.push(
          `q ${ORANJE_LICHT} rg ${MARGE - 4} ${(boven - hoogte).toFixed(2)} ${(tabelBreedte + 8).toFixed(2)} ${hoogte.toFixed(2)} re f Q`,
        );
      }
      tekenCellen(cellen, boven, hoogte, true, false);
      const lijn = boven - hoogte;
      if (huisstijl) {
        huidige.push(
          `q 1 w ${ORANJE} RG ${MARGE - 4} ${lijn.toFixed(2)} m ${(MARGE + tabelBreedte + 4).toFixed(2)} ${lijn.toFixed(2)} l S Q`,
        );
      } else {
        huidige.push(`0.75 w 0.6 G ${MARGE} ${lijn.toFixed(2)} m ${(BREEDTE - MARGE).toFixed(2)} ${lijn.toFixed(2)} l S`);
      }
      boven = lijn;
    };

    const nieuweTabelPagina = () => {
      nieuwePagina();
      titelOpPagina();
      boven = y + grootte;
      kopregel();
    };

    if (y < ONDERGRENS + regelhoogte * 3) {
      nieuwePagina();
      titelOpPagina();
      boven = y + grootte;
    }
    kopregel();

    for (const [rijNummer, rij] of blok.rijen.entries()) {
      const markering = blok.markeringen?.[rijNummer] ?? [];
      const cellen = blok.kolommen.map((kolom, index) =>
        kolom.vakje
          ? []
          : celRegels(rij[index] ?? "", kolom.breedte - (kolomMetMerk[index] ? MARKERING_RUIMTE : 0)),
      );
      const aantal = Math.max(1, ...cellen.map((regels) => regels.length));
      const hoogte = Math.max(regelhoogte, aantal * lijnHoogte + (aantal > 1 ? 9 : 6));
      if (boven - hoogte < ONDERGRENS) nieuweTabelPagina();
      tekenCellen(cellen, boven, hoogte, false, true, markering);
      if (huisstijl) {
        // Een dunne lijn onder elke rij: wie afvinkt, schiet zo niet een regel mis.
        const lijn = boven - hoogte;
        huidige.push(
          `q 0.5 w 0.85 G ${MARGE - 4} ${lijn.toFixed(2)} m ${(MARGE + tabelBreedte + 4).toFixed(2)} ${lijn.toFixed(2)} l S Q`,
        );
      }
      boven -= hoogte;
    }

    y = boven - grootte - 4;
    ruimte(6);
  }

  if (huidige.length > 0) paginas.push({ regels: huidige });
  if (paginas.length === 0) paginas.push({ regels: [] });

  // De voettekst met het paginanummer, als laatste zodat het totaal bekend is.
  if (opties.voettekst) {
    paginas.forEach((pagina, index) => {
      const tekst = `${opties.voettekst} · pagina ${index + 1} van ${paginas.length}`;
      pagina.regels.push(
        `BT /F1 8 Tf 1 0 0 1 ${MARGE} ${(ONDERGRENS - 24).toFixed(2)} Tm 0.45 g (${pdfTekst(tekst)}) Tj ET`,
      );
    });
  }

  return bouwPdf(paginas, opties.logo ?? null);
}

/** De objecten, de verwijzingen en de tabel achteraan. */
function bouwPdf(paginas: Pagina[], logo: PdfLogo | null): Uint8Array {
  const codeerder = new TextEncoder();
  const delen: Uint8Array[] = [];
  const posities: number[] = [];
  let lengte = 0;

  const zet = (tekst: string | Uint8Array) => {
    const data = typeof tekst === "string" ? codeerder.encode(tekst) : tekst;
    delen.push(data);
    lengte += data.length;
  };

  const object = (nummer: number, inhoud: string | Uint8Array) => {
    posities[nummer] = lengte;
    zet(`${nummer} 0 obj\n`);
    zet(inhoud);
    zet("\nendobj\n");
  };

  zet("%PDF-1.4\n%âãÏÓ\n");

  const eerstePagina = 4;
  const paginaIds = paginas.map((_pagina, index) => eerstePagina + index * 2);
  const totaalObjecten = eerstePagina + paginas.length * 2 + 1;

  object(1, `<< /Type /Catalog /Pages 2 0 R >>`);
  object(
    2,
    `<< /Type /Pages /Count ${paginas.length} /Kids [${paginaIds.map((id) => `${id} 0 R`).join(" ")}] >>`,
  );
  const logoId = logo ? totaalObjecten + 1 : null;
  object(
    3,
    `<< /Font << /F1 ${totaalObjecten - 1} 0 R /F2 ${totaalObjecten} 0 R >>${
      logoId ? ` /XObject << /Im1 ${logoId} 0 R >>` : ""
    } /ProcSet [/PDF /Text${logoId ? " /ImageC" : ""}] >>`,
  );

  paginas.forEach((pagina, index) => {
    const id = paginaIds[index];
    const inhoud = pagina.regels.join("\n");
    const data = codeerder.encode(inhoud);
    object(
      id,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${BREEDTE} ${HOOGTE}] /Resources 3 0 R /Contents ${id + 1} 0 R >>`,
    );
    posities[id + 1] = lengte;
    zet(`${id + 1} 0 obj\n<< /Length ${data.length} >>\nstream\n`);
    zet(data);
    zet("\nendstream\nendobj\n");
  });

  object(totaalObjecten - 1, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`);
  object(totaalObjecten, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>`);

  if (logo && logoId) {
    posities[logoId] = lengte;
    zet(
      `${logoId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${logo.breedte} /Height ${logo.hoogte} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.data.length} >>\nstream\n`,
    );
    zet(logo.data);
    zet("\nendstream\nendobj\n");
  }

  const laatste = logoId ?? totaalObjecten;
  const xref = lengte;
  let tabel = `xref\n0 ${laatste + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= laatste; i += 1) {
    tabel += `${String(posities[i] ?? 0).padStart(10, "0")} 00000 n \n`;
  }
  zet(tabel);
  zet(`trailer\n<< /Size ${laatste + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const uit = new Uint8Array(lengte);
  let wijzer = 0;
  for (const deel of delen) {
    uit.set(deel, wijzer);
    wijzer += deel.length;
  }
  return uit;
}

export { breedteVan, kortAf, ombreek, pdfTekst };
