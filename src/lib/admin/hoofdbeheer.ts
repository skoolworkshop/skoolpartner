/**
 * Bescherming van de hoofdbeheerder.
 *
 * Drie regels, op de server afgedwongen in elke beheeractie die rechten,
 * blokkades, verwijderingen of het inlogadres raakt:
 *
 *   1. Niemand sluit zichzelf buiten: je eigen account blokkeer, verwijder of
 *      degradeer je niet.
 *   2. Een gewone beheerder raakt een hoofdbeheerder niet aan: niet
 *      blokkeren, niet verwijderen, geen rechten afnemen en geen inlogadres
 *      wijzigen.
 *   3. Het laatste actieve hoofdbeheerdersaccount blijft altijd bestaan:
 *      niet blokkeren, niet verwijderen en niet degraderen, ook niet door een
 *      andere hoofdbeheerder.
 *
 * Het inlogadres van een hoofdbeheerder wijzigen kan bovendien niet via het
 * beheerportaal. Inloggen gaat met een code per e-mail: één tikfout in dat
 * adres en niemand komt er nog in. Dat doe je bewust in Supabase zelf.
 *
 * Deze module is puur, zodat de regels los te testen zijn.
 */

export type Beheeractie = "blokkeren" | "deblokkeren" | "verwijderen" | "rol_wijzigen" | "email_wijzigen";

export interface Account {
  id: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isBlocked: boolean;
}

export type Oordeel = { ok: true } | { ok: false; message: string };

export function beoordeelBeheeractie(params: {
  actie: Beheeractie;
  door: Account;
  doel: Account;
  /** Hoofdbeheerders die nu actief zijn (niet geblokkeerd), het doel meegeteld. */
  actieveHoofdbeheerders: number;
}): Oordeel {
  const { actie, door, doel } = params;
  const zelf = door.id === doel.id;

  if (actie === "deblokkeren") return { ok: true };

  if (zelf && actie !== "email_wijzigen") {
    return {
      ok: false,
      message:
        actie === "blokkeren"
          ? "Je kunt je eigen account niet blokkeren."
          : actie === "verwijderen"
            ? "Je kunt je eigen account niet verwijderen."
            : "Je kunt je eigen beheerdersrechten niet wijzigen.",
    };
  }

  if (!doel.isSuperAdmin) return { ok: true };

  if (actie === "email_wijzigen") {
    return {
      ok: false,
      message:
        "Het inlogadres van de hoofdbeheerder wijzig je niet hier: één tikfout en niemand kan nog inloggen. Doe dit in Supabase, Authentication, Users. De naam kun je wel aanpassen.",
    };
  }

  if (!door.isSuperAdmin) {
    return { ok: false, message: "Alleen een hoofdbeheerder kan een hoofdbeheerder blokkeren, verwijderen of rechten afnemen." };
  }

  const actiefNaActie = params.actieveHoofdbeheerders - (doel.isBlocked ? 0 : 1);
  if (actiefNaActie < 1) {
    return {
      ok: false,
      message: "Dit is het laatste actieve hoofdbeheerdersaccount. Dat kan niet worden geblokkeerd, verwijderd of gedegradeerd.",
    };
  }

  return { ok: true };
}
