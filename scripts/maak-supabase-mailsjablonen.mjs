/**
 * Maakt de dertien mailsjablonen voor Supabase (inloggen, registreren,
 * uitnodigen en de beveiligingsmeldingen) in één huisstijl.
 *
 *   node scripts/maak-supabase-mailsjablonen.mjs
 *
 * Schrijft naar supabase/email-templates. Daarna zet je ze in Supabase met
 * npm run auth:email-templates (zie de README daar), of plak je ze in het
 * dashboard onder Authentication > Email Templates.
 *
 * DE HUISSTIJL
 *
 *   Dezelfde opbouw als de mails die SkoolPartner zelf verstuurt: een oranje
 *   streep, het logo, "Hoi" met de voornaam, de tekst, een oranje knop, een
 *   groet en onderaan de gegevens van Skool Workshop.
 *
 * DE VOORNAAM
 *
 *   Supabase geeft de gegevens van het account mee als .Data. Wie zich zelf
 *   registreert, heeft daar first_name in staan. Ontbreekt die, dan staat er
 *   alleen "Hoi,". Het staat in twee keer "with", zodat een account zonder
 *   gegevens geen fout geeft in plaats van een mail.
 *
 * NIETS VERZONNEN
 *
 *   Elk adres en nummer hieronder staat ook in de handtekening van
 *   SkoolPartner (src/lib/inschrijving/handtekening.ts).
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const map = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "supabase", "email-templates");

const ORANJE = "#F39200";
const INKT = "#1A1A1A";
const GRIJS = "#6B6B6B";
const LETTERS = "Arial, Helvetica, sans-serif";

const AANHEF = `Hoi{{ with .Data }}{{ if .first_name }} {{ .first_name }}{{ end }}{{ end }},`;

const KANALEN = [
  ["LinkedIn", "https://www.linkedin.com/company/skool-workshop/"],
  ["Facebook", "https://www.facebook.com/skoolworkshop"],
  ["Instagram", "https://www.instagram.com/skoolworkshop/"],
  ["WhatsApp", "https://wa.me/31850653923"],
];

const p = (tekst, extra = "") =>
  `<p style="margin:0 0 14px 0;font:15px/23px ${LETTERS};color:${INKT};${extra}">${tekst}</p>`;
const klein = (tekst) => `<p style="margin:0 0 14px 0;font:13px/20px ${LETTERS};color:${GRIJS};">${tekst}</p>`;
const code = () =>
  `<p style="margin:4px 0 18px 0;font:bold 38px/44px ${LETTERS};letter-spacing:8px;color:${INKT};white-space:nowrap;">{{ .Token }}</p>`;
const knop = (tekst) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 18px 0;">
                <tr><td style="background:${ORANJE};border-radius:24px;">
                  <a href="{{ .ConfirmationURL }}" style="display:inline-block;padding:12px 22px;font:bold 15px/20px ${LETTERS};color:#FFFFFF;text-decoration:none;">${tekst}</a>
                </td></tr>
              </table>`;
const vet = (tekst) => `<strong style="word-break:break-all;">${tekst}</strong>`;

function mail(inhoud) {
  const kanalen = KANALEN.map(
    ([label, url]) =>
      `<td style="padding:0 4px;"><a href="${url}" style="display:inline-block;padding:0 10px;background:${ORANJE};border-radius:14px;font:bold 12px/26px ${LETTERS};color:#FFFFFF;text-decoration:none;">${label}</a></td>`,
  ).join("");

  return `<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Skool Workshop</title>
</head>
<body style="margin:0;padding:0;background:#F6F6F6;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#F6F6F6;">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:600px;max-width:100%;background:#FFFFFF;border-radius:12px;">
          <tr><td style="height:6px;line-height:6px;font-size:0;background:${ORANJE};border-radius:12px 12px 0 0;">&nbsp;</td></tr>
          <tr>
            <td style="padding:22px 28px 6px 28px;">
              <img src="{{ .SiteURL }}/brand/skool-workshop-logo.png" width="170" alt="Skool Workshop" style="display:block;border:0;width:170px;max-width:100%;height:auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px 24px 28px;">
              ${p(AANHEF)}
              ${inhoud}
              <p style="margin:18px 0 0 0;font:15px/22px ${LETTERS};color:${INKT};">Met vriendelijke groet,<br /><strong>Team Skool Workshop</strong></p>
            </td>
          </tr>
        </table>
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:600px;max-width:100%;">
          <tr><td align="center" style="padding:18px 12px 0 12px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${kanalen}</tr></table>
          </td></tr>
          <tr><td align="center" style="padding:12px 12px 0 12px;font:12px/18px ${LETTERS};color:${GRIJS};">
            <strong style="color:${INKT};">Skool Workshop</strong> &middot; Goeseelsstraat 27, Breda &middot; <a href="tel:0850653923" style="color:${GRIJS};text-decoration:none;">085-0653923</a> &middot; <a href="https://www.skoolworkshop.nl" style="color:${GRIJS};text-decoration:none;">www.skoolworkshop.nl</a>
            <div style="padding:8px 0 0 0;font:11px/16px ${LETTERS};color:${GRIJS};">Hulp nodig? Mail ons op boekingen@skoolworkshop.nl.</div>
          </td></tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;
}

const nietJij = "Was jij dit niet? Neem dan direct contact met ons op via boekingen@skoolworkshop.nl.";

const sjablonen = {
  "magic-link": {
    onderwerp: "Je inlogcode voor SkoolPartner",
    inhoud: [
      p("Met deze code log je in bij SkoolPartner:"),
      code(),
      p("De code is maar kort geldig en werkt één keer."),
      p("Liever direct verder? Dan kan het ook met deze knop:"),
      knop("Inloggen bij SkoolPartner"),
      klein("Heb je niet geprobeerd in te loggen? Dan kun je deze mail negeren."),
    ],
  },
  "confirm-signup": {
    onderwerp: "Bevestig je e-mailadres voor SkoolPartner",
    inhoud: [
      p("Bevestig je e-mailadres om je account voor SkoolPartner af te ronden."),
      knop("E-mailadres bevestigen"),
      p("Werkt de knop niet? Gebruik dan deze code:"),
      code(),
      klein("Heb je geen account aangemaakt? Dan kun je deze mail negeren."),
    ],
  },
  "invite-user": {
    onderwerp: "Je bent uitgenodigd voor SkoolPartner",
    inhoud: [
      p("Je bent uitgenodigd voor SkoolPartner, het klantportaal van Skool Workshop. Met de knop hieronder activeer je je account."),
      knop("Uitnodiging accepteren"),
      klein("Ken je deze uitnodiging niet? Dan kun je deze mail negeren."),
    ],
  },
  recovery: {
    onderwerp: "Herstel je toegang tot SkoolPartner",
    inhoud: [
      p("Met de knop hieronder herstel je je toegang tot SkoolPartner."),
      knop("Toegang herstellen"),
      klein("Heb je dit niet aangevraagd? Dan kun je deze mail negeren."),
    ],
  },
  "change-email": {
    onderwerp: "Bevestig je nieuwe e-mailadres voor SkoolPartner",
    inhoud: [
      p("Je hebt gevraagd om je adres voor SkoolPartner te wijzigen naar:"),
      p(vet("{{ .NewEmail }}")),
      knop("Nieuw e-mailadres bevestigen"),
      klein("Heb je dit niet aangevraagd? Bevestig de wijziging dan niet en neem contact met ons op."),
    ],
  },
  reauthentication: {
    onderwerp: "{{ .Token }} is je verificatiecode voor SkoolPartner",
    inhoud: [
      p("Vul deze code in om te bevestigen dat jij het bent:"),
      code(),
      p("De code is maar kort geldig en werkt één keer."),
      klein("Heb je dit niet aangevraagd? Dan kun je deze mail negeren."),
    ],
  },
  "password-changed-notification": {
    onderwerp: "Je wachtwoord voor SkoolPartner is gewijzigd",
    inhoud: [p("Het wachtwoord van je account voor SkoolPartner is gewijzigd."), klein(nietJij)],
  },
  "email-changed-notification": {
    onderwerp: "Je e-mailadres voor SkoolPartner is gewijzigd",
    inhoud: [
      p(`Het e-mailadres van je account is gewijzigd van ${vet("{{ .OldEmail }}")} naar ${vet("{{ .Email }}")}.`),
      klein(nietJij),
    ],
  },
  "phone-changed-notification": {
    onderwerp: "Je telefoonnummer voor SkoolPartner is gewijzigd",
    inhoud: [
      p(`Het telefoonnummer van je account is gewijzigd van ${vet("{{ .OldPhone }}")} naar ${vet("{{ .Phone }}")}.`),
      klein(nietJij),
    ],
  },
  "mfa-enrolled-notification": {
    onderwerp: "Nieuwe verificatiemethode toegevoegd aan SkoolPartner",
    inhoud: [p(`De verificatiemethode ${vet("{{ .FactorType }}")} is aan je account toegevoegd.`), klein(nietJij)],
  },
  "mfa-unenrolled-notification": {
    onderwerp: "Verificatiemethode verwijderd uit SkoolPartner",
    inhoud: [p(`De verificatiemethode ${vet("{{ .FactorType }}")} is uit je account verwijderd.`), klein(nietJij)],
  },
  "identity-linked-notification": {
    onderwerp: "Nieuwe inlogmethode gekoppeld aan SkoolPartner",
    inhoud: [p(`De inlogmethode ${vet("{{ .Provider }}")} is gekoppeld aan ${vet("{{ .Email }}")}.`), klein(nietJij)],
  },
  "identity-unlinked-notification": {
    onderwerp: "Inlogmethode verwijderd uit SkoolPartner",
    inhoud: [p(`De inlogmethode ${vet("{{ .Provider }}")} is verwijderd van ${vet("{{ .Email }}")}.`), klein(nietJij)],
  },
};

for (const [naam, sjabloon] of Object.entries(sjablonen)) {
  await writeFile(path.join(map, `${naam}.html`), mail(sjabloon.inhoud.join("\n              ")), "utf8");
  await writeFile(path.join(map, `${naam}-subject.txt`), `${sjabloon.onderwerp}\n`, "utf8");
}
console.log(`${Object.keys(sjablonen).length} sjablonen geschreven naar ${map}`);
