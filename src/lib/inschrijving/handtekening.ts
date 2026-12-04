/**
 * De e-mailhandtekening van Skool Workshop, als HTML.
 *
 * WAAROM GEEN PLAATJE VAN DE HELE HANDTEKENING
 *
 *   Een handtekening als één afbeelding is op elk scherm scherp, maar verder
 *   alleen maar nadelen: je kunt het telefoonnummer niet aantikken, het
 *   e-mailadres niet kopiëren, de tekst niet zoeken en niets voorlezen. En in
 *   elke mailprogramma dat afbeeldingen blokkeert, en dat zijn er veel, blijft
 *   er niets over. Daarom is dit echte tekst met echte links.
 *
 * WAT E-MAIL WEL EN NIET KAN
 *
 *   Outlook rendert met Word. Geen flexbox, geen grid, geen stylesheet in de
 *   kop. Daarom tabellen voor de indeling en alle opmaak inline. Dat ziet er
 *   in de code ouderwets uit en is in de mailbox precies goed.
 *
 * WAT HIER NOOIT IN KOMT
 *
 *   Een verzonnen link. Elke URL hieronder staat op skoolworkshop.nl of in de
 *   instellingen van het systeem. Ontbreekt er iets, dan blijft het weg in
 *   plaats van dat er iets plausibels wordt ingevuld.
 */

/**
 * Eén regel in een tabel in de mail. Zacht is grijs, bijvoorbeeld een pauze.
 * Met een ruimte erbij wordt het een planning met drie vaste delen: tijd,
 * workshop en lokaal.
 */
export interface MailTabelRegel {
  tijd: string;
  wat: string;
  ruimte?: string | null;
  zacht?: boolean;
}

export interface SocialLink {
  label: string;
  url: string;
  /**
   * Een vierkant icoon van minstens 64 bij 64 pixels op een openbaar adres.
   * Ontbreekt die, dan wordt het een nette tekstlink. Nooit een icoon van een
   * andere partij meelinken: dat laadt traag en kan zomaar verdwijnen.
   */
  icoon?: string | null;
}

export interface Handtekening {
  naam: string;
  functie: string;
  bedrijf: string;
  telefoon: string;
  /** Zoals je hem belt, zonder spaties. */
  telefoonLink: string;
  email: string;
  website: string;
  websiteLabel: string;
  adres: string;
  logo: string | null;
  logoBreedte: number;
  social: SocialLink[];
}

/**
 * De gegevens zoals ze op de website en in de instellingen staan.
 *
 * Bijgewerkt op 9 november 2026. Verandert er iets, dan pas je het hier aan,
 * of je zet een eigen versie in de instelling email_signature.
 */
export const STANDAARD_HANDTEKENING: Handtekening = {
  naam: "Clinten Piqué",
  functie: "Bedrijfsleider",
  bedrijf: "Skool Workshop",
  telefoon: "085-0653923",
  telefoonLink: "tel:0850653923",
  email: "info@skoolworkshop.nl",
  website: "https://www.skoolworkshop.nl",
  websiteLabel: "www.skoolworkshop.nl",
  adres: "Goeseelsstraat 27, Breda",
  /*
    Het logo staat in SkoolPartner zelf, onder /brand. Dat is bewust niet het
    bestand op de WordPress-website: die kan verhuizen of in onderhoud staan,
    en dan zit er een kapot plaatje in elke verstuurde mail. Het adres wordt
    bij het versturen aangevuld met het domein waarop SkoolPartner draait.
  */
  logo: "/brand/skool-workshop-logo.png",
  logoBreedte: 180,
  social: [
    { label: "LinkedIn", url: "https://www.linkedin.com/company/skool-workshop/" },
    { label: "Facebook", url: "https://www.facebook.com/skoolworkshop" },
    { label: "Instagram", url: "https://www.instagram.com/skoolworkshop/" },
    { label: "WhatsApp", url: "https://wa.me/31850653923" },
  ],
};

/**
 * De handtekening voor automatische mails: van het team, niet van één
 * persoon. Dezelfde contactgegevens, zonder naam en functie.
 */
export const TEAM_HANDTEKENING: Handtekening = {
  ...STANDAARD_HANDTEKENING,
  naam: "Team Skool Workshop",
  functie: "",
};

const ORANJE = "#F39200";
const INKT = "#1A1A1A";
const GRIJS = "#6B6B6B";
const LIJN = "#E3E3E3";
const LETTERS = "Arial, Helvetica, sans-serif";

/** Tekst die veilig in HTML mag staan. */
export function veilig(waarde: string): string {
  return waarde
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Alleen adressen waarvan we weten waar ze heen gaan.
 *
 * Een handtekening die uit instellingen komt, is een plek waar iemand per
 * ongeluk of expres iets anders neer kan zetten. Vandaar deze zeef.
 */
export function veiligeUrl(url: string): string | null {
  const schoon = url.trim();
  if (/^https:\/\/[^\s"'<>]+$/i.test(schoon)) return schoon;
  // Alleen zodat het logo zichtbaar is als je lokaal het voorbeeld bekijkt.
  // In een echte mailbox komt zo'n adres nooit aan, en dat hoeft ook niet.
  if (/^http:\/\/localhost(:\d+)?\/[^\s"'<>]*$/i.test(schoon)) return schoon;
  if (/^tel:[0-9+\-\s]+$/i.test(schoon)) return schoon;
  if (/^mailto:[^\s"'<>@]+@[^\s"'<>@]+$/i.test(schoon)) return schoon;
  return null;
}

function link(url: string, tekst: string, kleur = INKT, vet = false): string {
  const veiligUrl = veiligeUrl(url);
  const inhoud = veilig(tekst);
  if (!veiligUrl) return inhoud;
  return `<a href="${veilig(veiligUrl)}" style="color:${kleur};text-decoration:none;${
    vet ? "font-weight:bold;" : ""
  }">${inhoud}</a>`;
}

/**
 * De handtekening zoals hij onder de mail komt.
 *
 * De indeling volgt de bestaande handtekening: links de naam en de functie,
 * rechts de contactgegevens met een oranje streep ertussen, en daaronder het
 * logo met de socialmedialinks.
 */
export function maakHandtekening(
  gegevens: Handtekening = STANDAARD_HANDTEKENING,
  opties: { logoRij?: boolean } = {},
): string {
  const logoRij = opties.logoRij ?? true;
  const regels: { icoon: string; inhoud: string }[] = [];

  if (gegevens.telefoon) {
    regels.push({ icoon: "Tel", inhoud: link(gegevens.telefoonLink, gegevens.telefoon) });
  }
  if (gegevens.email) {
    regels.push({ icoon: "Mail", inhoud: link(`mailto:${gegevens.email}`, gegevens.email) });
  }
  if (gegevens.website) {
    regels.push({ icoon: "Web", inhoud: link(gegevens.website, gegevens.websiteLabel) });
  }
  if (gegevens.adres) {
    regels.push({ icoon: "Adres", inhoud: veilig(gegevens.adres) });
  }

  const contactRegels = regels
    .map(
      (regel) => `
            <tr>
              <td style="padding:0 10px 6px 0;font:11px/16px ${LETTERS};color:${ORANJE};white-space:nowrap;">${veilig(
                regel.icoon,
              )}</td>
              <td style="padding:0 0 6px 0;font:14px/18px ${LETTERS};color:${INKT};">${regel.inhoud}</td>
            </tr>`,
    )
    .join("");

  const socialCellen = gegevens.social
    .map((item) => {
      const url = veiligeUrl(item.url);
      if (!url) return "";
      const icoon = item.icoon ? veiligeUrl(item.icoon) : null;
      const inhoud = icoon
        ? `<img src="${veilig(icoon)}" width="28" height="28" alt="${veilig(
            item.label,
          )}" style="display:block;border:0;border-radius:14px;" />`
        : `<span style="font:bold 12px/28px ${LETTERS};color:#FFFFFF;">${veilig(item.label)}</span>`;

      return `<td style="padding:0 0 0 8px;">
                <a href="${veilig(url)}" style="text-decoration:none;">
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="background:${ORANJE};border-radius:14px;">
                    <tr><td align="center" style="padding:0 ${
                      icoon ? "0" : "10px"
                    };height:28px;">${inhoud}</td></tr>
                  </table>
                </a>
              </td>`;
    })
    .join("");

  const logo = gegevens.logo && veiligeUrl(gegevens.logo);

  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;">
  <tr>
    <td style="padding:18px 0 0 0;font:14px/20px ${LETTERS};color:${INKT};">Met vriendelijke groet,</td>
  </tr>
  <tr>
    <td style="padding:14px 0 0 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td valign="top" style="padding:0 24px 0 0;">
            <div style="font:bold 17px/22px ${LETTERS};color:${INKT};">${veilig(gegevens.naam)}</div>${
              gegevens.functie
                ? `
            <div style="font:14px/20px ${LETTERS};color:${INKT};">${veilig(gegevens.functie)} | ${veilig(
              gegevens.bedrijf,
            )}</div>`
                : ""
            }
          </td>
          <td valign="top" style="border-left:2px solid ${ORANJE};padding:0 0 0 24px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0">${contactRegels}
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
${
    logoRij
      ? `
  <tr>
    <td style="padding:16px 0 0 0;border-top:1px solid ${LIJN};"></td>
  </tr>
  <tr>
    <td style="padding:14px 0 0 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
        <tr>
          <td valign="middle">${
            logo
              ? `<img src="${veilig(logo)}" width="${gegevens.logoBreedte}" alt="${veilig(
                  gegevens.bedrijf,
                )}" style="display:block;border:0;width:${gegevens.logoBreedte}px;max-width:100%;height:auto;" />`
              : `<span style="font:bold 16px/20px ${LETTERS};color:${INKT};">${veilig(gegevens.bedrijf)}</span>`
          }</td>
          <td valign="middle" align="right">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${socialCellen}</tr></table>
          </td>
        </tr>
      </table>
    </td>
  </tr>`
      : ""
  }
</table>`.trim();
}

/** De ronde knoppen naar onze kanalen, los, voor onderaan de mail. */
function socialRij(gegevens: Handtekening): string {
  return gegevens.social
    .map((item) => {
      const url = veiligeUrl(item.url);
      if (!url) return "";
      return `<td style="padding:0 4px;">
                <a href="${veilig(url)}" style="display:inline-block;padding:0 10px;background:${ORANJE};border-radius:14px;font:bold 12px/26px ${LETTERS};color:#FFFFFF;text-decoration:none;">${veilig(
                  item.label,
                )}</a>
              </td>`;
    })
    .join("");
}

/** Dezelfde gegevens als platte tekst, voor wie geen HTML krijgt of wil. */
export function handtekeningTekst(gegevens: Handtekening = STANDAARD_HANDTEKENING): string {
  return [
    "Met vriendelijke groet,",
    "",
    gegevens.naam,
    gegevens.functie ? `${gegevens.functie} | ${gegevens.bedrijf}` : "",
    gegevens.telefoon,
    gegevens.email,
    gegevens.websiteLabel,
    gegevens.adres,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * De hele mail: de tekst van de medewerker met de handtekening eronder.
 *
 * Alinea's worden gescheiden door een lege regel, losse regelafbrekingen
 * blijven staan. Zo komt wat iemand in het tekstvak typt er ook zo uit.
 */
/** Het logo heeft een volledig adres nodig: een mailbox kent ons domein niet. */
export function metDomein(gegevens: Handtekening, siteUrl: string): Handtekening {
  if (!gegevens.logo || !gegevens.logo.startsWith("/")) return gegevens;
  return { ...gegevens, logo: `${siteUrl.replace(/\/+$/, "")}${gegevens.logo}` };
}

/**
 * De planning in de mail.
 *
 * WAAROM ZO EN NIET MET EEN MEDIA QUERY
 *
 *   Mails blijven hier bewust zonder stylesheet en zonder classes (zie boven),
 *   dus een media query voor telefoons kan niet. Daarom de bekende "fluid
 *   hybrid" opbouw: workshop en lokaal zijn twee inline-blokken met een vaste
 *   maximale breedte. Is er ruimte, dan staan ze naast elkaar en vormen ze
 *   over alle regels heen rechte kolommen: tijd, workshop, lokaal. Op een
 *   smal scherm zakt het lokaal vanzelf onder de workshop, net als in de app.
 *   Outlook op Windows kent geen inline-block en krijgt daarom via een
 *   voorwaardelijk commentaar dezelfde drie kolommen als gewone tabel.
 *
 *   Zonder ruimtes in de planning blijft het de tabel met twee kolommen.
 */
const TIJD_BREEDTE = 124;
const WORKSHOP_BREEDTE = 240;
const LOKAAL_BREEDTE = 156;

function mailTabel(regels: MailTabelRegel[]): string {
  const metLokaal = regels.some((regel) => !regel.zacht && regel.ruimte?.trim());
  const rand = `border-bottom:1px solid ${LIJN};`;
  const tijdCel = (inhoud: string, stijl: string) =>
    `<td valign="top" width="${TIJD_BREEDTE}" style="width:${TIJD_BREEDTE}px;padding:9px 12px 9px 0;${rand}${stijl}white-space:nowrap;">${inhoud}</td>`;

  if (!metLokaal) {
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 16px 0;border-collapse:collapse;">
                ${regels
                  .map(
                    (regel) => `<tr>
                  ${tijdCel(veilig(regel.tijd), `font:${regel.zacht ? "" : "bold "}14px/20px ${LETTERS};color:${regel.zacht ? GRIJS : INKT};`)}
                  <td valign="top" style="padding:9px 0;${rand}font:14px/20px ${LETTERS};color:${regel.zacht ? GRIJS : INKT};">${veilig(regel.wat)}</td>
                </tr>`,
                  )
                  .join("")}
              </table>`;
  }

  // Twee blokken naast elkaar die op een smal scherm onder elkaar zakken.
  const tweeDelen = (links: string, rechts: string) => `<!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td valign="top" width="${WORKSHOP_BREEDTE}"><![endif]-->
                    <div style="display:inline-block;vertical-align:top;width:100%;max-width:${WORKSHOP_BREEDTE}px;">${links}</div>
                    <!--[if mso]></td><td valign="top" width="${LOKAAL_BREEDTE}"><![endif]-->
                    ${rechts ? `<div style="display:inline-block;vertical-align:top;width:100%;max-width:${LOKAAL_BREEDTE}px;">${rechts}</div>` : ""}
                    <!--[if mso]></td></tr></table><![endif]-->`;

  const kopStijl = `font:bold 11px/16px ${LETTERS};color:${GRIJS};letter-spacing:0.5px;text-transform:uppercase;`;
  const kop = `<tr>
                  ${tijdCel("Tijd", `padding-top:0;padding-bottom:7px;vertical-align:bottom;${kopStijl}`)}
                  <td valign="bottom" style="padding:0 0 7px 0;${rand}font-size:0;line-height:0;">
                    ${tweeDelen(`<div style="${kopStijl}padding-right:12px;">Workshop</div>`, `<div style="${kopStijl}">Lokaal</div>`)}
                  </td>
                </tr>`;

  const rijen = regels
    .map((regel) => {
      if (regel.zacht) {
        return `<tr>
                  ${tijdCel(veilig(regel.tijd), `font:14px/20px ${LETTERS};color:${GRIJS};`)}
                  <td valign="top" style="padding:9px 0;${rand}font:14px/20px ${LETTERS};color:${GRIJS};">${veilig(regel.wat)}</td>
                </tr>`;
      }
      const ruimte = regel.ruimte?.trim();
      return `<tr>
                  ${tijdCel(veilig(regel.tijd), `font:bold 14px/20px ${LETTERS};color:${INKT};`)}
                  <td valign="top" style="padding:9px 0;${rand}font-size:0;line-height:0;">
                    ${tweeDelen(
                      `<div style="font:bold 14px/20px ${LETTERS};color:${INKT};padding-right:12px;">${veilig(regel.wat)}</div>`,
                      ruimte ? `<div style="font:14px/20px ${LETTERS};color:${GRIJS};">${veilig(ruimte)}</div>` : "",
                    )}
                  </td>
                </tr>`;
    })
    .join("");

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 16px 0;border-collapse:collapse;">
                ${kop}${rijen}
              </table>`;
}

export function maakMailHtml(params: {
  tekst: string;
  handtekening?: Handtekening;
  /**
   * Een knop onder de tekst, bijvoorbeeld naar de online indeling of het
   * portaal. Komt als oranje knop in de mail en als gewone link in de tekst.
   */
  naschrift?: { tekst: string; url: string } | null;
  /** Een korte regel onderaan: waarom iemand deze mail krijgt. */
  reden?: string | null;
  /** Een tabel na de tekst, bijvoorbeeld de planning: tijd links, wat rechts. */
  tabel?: MailTabelRegel[] | null;
  /** Tekst na de tabel. */
  naTabel?: string | null;
}): string {
  const gegevens = params.handtekening ?? STANDAARD_HANDTEKENING;

  const alineas = params.tekst
    .split(/\n\s*\n/)
    .map((stuk) => stuk.trim())
    .filter(Boolean)
    .map(
      (stuk) =>
        `<p style="margin:0 0 14px 0;font:15px/23px ${LETTERS};color:${INKT};">${veilig(stuk).replace(
          /\n/g,
          "<br />",
        )}</p>`,
    )
    .join("\n              ");

  const tabel = params.tabel && params.tabel.length > 0 ? mailTabel(params.tabel) : "";

  const naTabel = (params.naTabel ?? "")
    .split(/\n\s*\n/)
    .map((stuk) => stuk.trim())
    .filter(Boolean)
    .map(
      (stuk) =>
        `<p style="margin:0 0 14px 0;font:15px/23px ${LETTERS};color:${INKT};">${veilig(stuk).replace(
          /\n/g,
          "<br />",
        )}</p>`,
    )
    .join("\n              ");

  const knopUrl = params.naschrift ? veiligeUrl(params.naschrift.url) : null;
  const knop =
    params.naschrift && knopUrl
      ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 8px 0;">
                <tr>
                  <td style="background:${ORANJE};border-radius:24px;">
                    <a href="${veilig(knopUrl)}" style="display:inline-block;padding:12px 22px;font:bold 15px/20px ${LETTERS};color:#FFFFFF;text-decoration:none;">${veilig(
                      params.naschrift.tekst,
                    )}</a>
                  </td>
                </tr>
              </table>`
      : "";

  const logo = gegevens.logo && veiligeUrl(gegevens.logo);
  const kop = logo
    ? `<img src="${veilig(logo)}" width="170" alt="${veilig(
        gegevens.bedrijf,
      )}" style="display:block;border:0;width:170px;max-width:100%;height:auto;" />`
    : `<span style="font:bold 20px/24px ${LETTERS};color:${INKT};">${veilig(gegevens.bedrijf)}</span>`;

  const contact = [
    gegevens.adres ? veilig(gegevens.adres) : null,
    gegevens.telefoon ? link(gegevens.telefoonLink, gegevens.telefoon, GRIJS) : null,
    gegevens.website ? link(gegevens.website, gegevens.websiteLabel, GRIJS) : null,
  ]
    .filter(Boolean)
    .join(" &middot; ");

  const reden = params.reden?.trim()
    ? `<div style="font:11px/16px ${LETTERS};color:${GRIJS};padding:8px 0 0 0;">${veilig(params.reden.trim())}</div>`
    : "";

  return `<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${veilig(gegevens.bedrijf)}</title>
</head>
<body style="margin:0;padding:0;background:#F6F6F6;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#F6F6F6;">
    <tr>
      <td align="center" style="padding:24px 8px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:100%;max-width:600px;background:#FFFFFF;border-radius:12px;">
          <tr>
            <td style="height:6px;line-height:6px;font-size:0;background:${ORANJE};border-radius:12px 12px 0 0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:22px 28px 6px 28px;">
              ${kop}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px 24px 28px;">
              ${alineas}
              ${tabel}
              ${naTabel}
              ${knop}
              ${maakHandtekening(gegevens, { logoRij: false })}
            </td>
          </tr>
        </table>
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:100%;max-width:600px;">
          <tr>
            <td align="center" style="padding:18px 0 0 0;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${socialRij(gegevens)}</tr></table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:12px 12px 0 12px;font:12px/18px ${LETTERS};color:${GRIJS};">
              <strong style="color:${INKT};">${veilig(gegevens.bedrijf)}</strong> &middot; ${contact}
              ${reden}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
