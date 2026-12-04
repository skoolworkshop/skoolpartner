import "server-only";

import {
  handtekeningTekst,
  maakMailHtml,
  metDomein,
  TEAM_HANDTEKENING,
  type Handtekening,
  type MailTabelRegel,
} from "@/lib/inschrijving/handtekening";
import { maakBericht, type Bijlage } from "@/lib/inschrijving/mail";
import { resolveSiteUrl } from "@/lib/site-url";
import { aanhef } from "@/lib/mail/aanhef";

export { aanhef, voornaam } from "@/lib/mail/aanhef";

/**
 * Eén manier om een mail van Skool Workshop te maken.
 *
 * Elke mail die SkoolPartner verstuurt, gaat hierlangs: aan een school, aan
 * een leerling en aan onszelf. Dan ziet hij er altijd hetzelfde uit: het logo
 * bovenaan, een persoonlijke aanhef, de tekst, eventueel een oranje knop, de
 * handtekening en onderaan de gegevens van Skool Workshop.
 *
 * Er gaat altijd een platte tekstversie mee, met dezelfde inhoud. Die leest
 * een mailprogramma dat geen opmaak toont, en een spamfilter kijkt er ook
 * naar.
 */
export async function huisstijlBericht(params: {
  van: string;
  naar: string[];
  kopie?: string[];
  antwoordNaar?: string;
  onderwerp: string;
  /** Voor de aanhef. Leeg of onbekend wordt "Hoi,". */
  naam?: string | null;
  /** Een eigen aanhef, bijvoorbeeld "Hoi team,". Gaat voor naam. */
  aanhefTekst?: string;
  /** De tekst zonder aanhef en zonder groet. Alinea's met een lege regel ertussen. */
  tekst: string;
  knop?: { tekst: string; url: string } | null;
  reden?: string | null;
  bijlagen?: Bijlage[];
  /** Een tabel na de tekst, zoals de planning. */
  tabel?: MailTabelRegel[] | null;
  /** Tekst na de tabel. */
  naTabel?: string | null;
  /** Standaard het team. Alleen een persoonlijke mail heeft een eigen handtekening. */
  handtekening?: Handtekening;
}): Promise<string> {
  const handtekening = metDomein(params.handtekening ?? TEAM_HANDTEKENING, await resolveSiteUrl());
  const kern = [params.aanhefTekst ?? aanhef(params.naam), "", params.tekst.trim()].join("\n");

  const platteTekst = [
    kern,
    ...(params.tabel && params.tabel.length > 0
      ? ["", ...params.tabel.map((regel) => `${regel.tijd}   ${[regel.wat, regel.ruimte].filter(Boolean).join(" · ")}`)]
      : []),
    ...(params.naTabel?.trim() ? ["", params.naTabel.trim()] : []),
    ...(params.knop ? ["", `${params.knop.tekst}: ${params.knop.url}`] : []),
    "",
    handtekeningTekst(params.handtekening ?? TEAM_HANDTEKENING),
  ]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");

  return maakBericht({
    van: params.van,
    naar: params.naar,
    kopie: params.kopie,
    antwoordNaar: params.antwoordNaar,
    onderwerp: params.onderwerp,
    tekst: platteTekst,
    html: maakMailHtml({
      tekst: kern,
      handtekening,
      naschrift: params.knop ?? null,
      reden: params.reden ?? null,
      tabel: params.tabel ?? null,
      naTabel: params.naTabel ?? null,
    }),
    bijlagen: params.bijlagen,
  });
}
