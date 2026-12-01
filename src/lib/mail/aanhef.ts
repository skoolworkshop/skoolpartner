/**
 * De aanhef van elke mail: "Hoi" met de voornaam.
 *
 * Los van de rest, zodat het zonder server te testen is.
 *
 * Een voornaam halen we alleen uit iets wat op een naam lijkt. Een e-mailadres,
 * een losse voorletter ("J.") of niets levert gewoon "Hoi," op. Liever geen
 * naam dan een rare naam.
 */
export function voornaam(naam: string | null | undefined): string | null {
  const schoon = (naam ?? "").trim();
  if (!schoon || schoon.includes("@")) return null;

  const eerste = schoon.split(/\s+/)[0] ?? "";
  if (eerste.length < 2 || eerste.endsWith(".")) return null;
  if (!/\p{L}/u.test(eerste)) return null;

  // Een naam in hoofdletters of kleine letters netjes maken: "MARIEKE" wordt "Marieke".
  const alleenHoofd = eerste === eerste.toUpperCase();
  const alleenKlein = eerste === eerste.toLowerCase();
  if (alleenHoofd || alleenKlein) {
    return eerste.charAt(0).toUpperCase() + eerste.slice(1).toLowerCase();
  }
  return eerste;
}

export function aanhef(naam: string | null | undefined): string {
  const eerste = voornaam(naam);
  return eerste ? `Hoi ${eerste},` : "Hoi,";
}
