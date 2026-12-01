/**
 * Een bestand naar een ondertekende uploadlink van Supabase Storage sturen,
 * met voortgang.
 *
 * WAAROM NIET GEWOON supabase-js
 *
 *   uploadToSignedUrl van supabase-js gebruikt fetch, en fetch meldt niet hoe
 *   ver een upload is. Bij een video van 40 MB stond er dan minutenlang alleen
 *   "bezig…", en dat ziet er precies zo uit als een upload die vastzit. Met
 *   XMLHttpRequest krijgen we per bestand het percentage en de snelheid.
 *
 *   Wat er verstuurd wordt is hetzelfde als wat supabase-js doet: een PUT naar
 *   /object/upload/sign/<bucket>/<pad>?token=..., met het bestand in een
 *   formulier en x-upsert op false.
 */

export interface Voortgang {
  verstuurd: number;
  totaal: number;
}

export type UploadUitkomst = { ok: true } | { ok: false; fout: string };

export function signedUploadUrl(params: { supabaseUrl: string; bucket: string; pad: string; token: string }): string {
  const pad = `${params.bucket}/${params.pad.replace(/^\/+/, "")}`
    .split("/")
    .map((deel) => encodeURIComponent(deel))
    .join("/");
  const url = new URL(`${params.supabaseUrl.replace(/\/$/, "")}/storage/v1/object/upload/sign/${pad}`);
  url.searchParams.set("token", params.token);
  return url.toString();
}

/** Maakt van een foutantwoord van Storage een zin die iemand begrijpt. */
export function leesFout(status: number, tekst: string): string {
  let melding = "";
  try {
    const json = JSON.parse(tekst) as { message?: string; error?: string };
    melding = json.message ?? json.error ?? "";
  } catch {
    melding = tekst.slice(0, 200);
  }
  if (status === 413 || /maximum allowed size|too large/i.test(melding)) {
    return "Dit bestand is groter dan Supabase toestaat. Voeg het toe als downloadlink, bijvoorbeeld via WeTransfer.";
  }
  if (status === 400 && /token|signature|expired/i.test(melding)) {
    return "De uploadlink is verlopen. Kies het bestand opnieuw.";
  }
  return melding ? `Uploaden lukte niet: ${melding}` : `Uploaden lukte niet (fout ${status}).`;
}

export function uploadMetVoortgang(params: {
  url: string;
  anonKey: string;
  bestand: File;
  opVoortgang: (voortgang: Voortgang) => void;
}): Promise<UploadUitkomst> {
  return new Promise((klaar) => {
    const verzoek = new XMLHttpRequest();
    verzoek.open("PUT", params.url);
    // Alleen de publieke sleutel als apikey. Geen Authorization-kop: de
    // ondertekende link is zelf het bewijs, en een publishable key
    // (sb_publishable_...) is geen JWT en hoort daar niet in.
    verzoek.setRequestHeader("apikey", params.anonKey);
    verzoek.setRequestHeader("x-upsert", "false");

    verzoek.upload.onprogress = (gebeurtenis) => {
      if (gebeurtenis.lengthComputable) {
        params.opVoortgang({ verstuurd: gebeurtenis.loaded, totaal: gebeurtenis.total });
      }
    };
    verzoek.onload = () => {
      if (verzoek.status >= 200 && verzoek.status < 300) klaar({ ok: true });
      else klaar({ ok: false, fout: leesFout(verzoek.status, verzoek.responseText) });
    };
    verzoek.onerror = () =>
      klaar({ ok: false, fout: "De verbinding viel weg tijdens het uploaden. Probeer het opnieuw." });
    verzoek.onabort = () => klaar({ ok: false, fout: "Het uploaden is afgebroken." });

    const formulier = new FormData();
    formulier.append("cacheControl", "3600");
    formulier.append("", params.bestand);
    verzoek.send(formulier);
  });
}
