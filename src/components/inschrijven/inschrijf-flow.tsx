"use client";

import { useRef, useState, useTransition } from "react";
import { ChevronDown, MapPin } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { formatShortDate, formatTime } from "@/lib/format";
import type { AanbodRonde, PubliekeDag } from "@/lib/inschrijving/publiek";
import type { Stand } from "@/app/inschrijven/[slug]/actions";
import {
  bevestigCodeAction,
  bevestigInschrijvingAction,
  bevestigNaamAction,
  codeAction,
  kiesAction,
  mailZoekAction,
  poortAction,
  standAction,
  vraagCodeAction,
  zoekAction,
} from "@/app/inschrijven/[slug]/actions";

/**
 * De inschrijfpagina voor een leerling.
 *
 * TWEE DEUREN, EEN SCHERM
 *
 *   Eerst de toegangscode van de dag. Die krijgt de hele klas van de docent,
 *   samen met de link. Hij zegt alleen dat je bij deze dag hoort.
 *
 *   Daarna bewijzen wie je bent. Dat gaat op één van twee manieren, en welke
 *   het is bepaalt de beheerder per dag:
 *
 *     je persoonlijke code, die je van je mentor hebt gekregen, of
 *     een cijfercode die naar je schoolmail gaat.
 *
 *   Alleen je naam aanklikken kan ook, maar dat staat standaard uit. Iedereen
 *   in de klas kent namelijk elkaars naam, en dan kan een klasgenoot jouw
 *   workshops omgooien.
 *
 * WAT ER NIET OP STAAT
 *
 *   De namen van klasgenoten. Op codes staat er helemaal geen naam op het
 *   scherm tot je je eigen code hebt ingevuld. Gaat het via de schoolmail, dan
 *   komen er hooguit vijf namen uit je eigen klas in beeld bij een typefout,
 *   en daar komt niets achter vandaan zonder de code uit de mail.
 *
 * OP EEN TELEFOON
 *
 *   Eén veld per stap, grote knoppen, en het juiste toetsenbord: cijfers bij
 *   een cijfercode. Dit moet lukken in de pauze, op een schoolplein, bij een
 *   leerling van tien.
 *
 * VOL IS VOL
 *
 *   Een volle workshop blijft staan, maar zonder knop. Weghalen zou
 *   verwarrender zijn: dan denk je dat je iets verkeerd ziet, terwijl iemand
 *   gewoon eerder was.
 */

type Stap = "poort" | "wie" | "mailcode" | "kiezen" | "klaar";

const MAILVORM = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Een keuze meteen op het scherm zetten, voordat de server antwoordt.
 *
 * Zo voelt kiezen direct. Het antwoord van de server komt daarna en is
 * leidend: was iemand je net voor, dan zie je dat alsnog.
 */
export function kiesOpScherm(aanbod: AanbodRonde[], sessieId: string): AanbodRonde[] {
  const ronde = aanbod.find((regel) => regel.mogelijkheden.some((optie) => optie.id === sessieId));
  if (!ronde) return aanbod;
  const nieuw = ronde.mogelijkheden.find((optie) => optie.id === sessieId)!;
  const oud = ronde.mogelijkheden.find((optie) => optie.gekozen) ?? null;

  return aanbod.map((regel) => {
    if (regel.id === ronde.id) {
      return {
        ...regel,
        mogelijkheden: regel.mogelijkheden.map((optie) => ({
          ...optie,
          gekozen: optie.id === sessieId,
          vrij: optie.id === sessieId ? optie.vrij - 1 : optie.id === oud?.id ? optie.vrij + 1 : optie.vrij,
        })),
      };
    }
    return {
      ...regel,
      mogelijkheden: regel.mogelijkheden.map((optie) => ({
        ...optie,
        alGekozen:
          optie.workshopId === nieuw.workshopId ? true : optie.workshopId === oud?.workshopId ? false : optie.alGekozen,
      })),
    };
  });
}

/** Hoeveel rondes nog een keuze nodig hebben. Zelfde regel als op de server. */
export function telOpen(aanbod: AanbodRonde[]): number {
  return aanbod.filter(
    (ronde) => !ronde.pauze && ronde.mogelijkheden.length > 0 && !ronde.mogelijkheden.some((optie) => optie.gekozen),
  ).length;
}

type MailStatus = "verstuurd" | "al-verstuurd" | "uit";

export function InschrijfFlow({
  slug,
  dag,
  beginStap = "poort",
  voorbeeld,
}: {
  slug: string;
  dag: PubliekeDag;
  /**
   * Alleen voor de visuele controle in tools/harness: daarmee is elke stap op
   * 390 pixels te bekijken zonder dat er een echte code ingevuld hoeft te
   * worden. In de app begint het altijd bij de toegangscode van de dag.
   */
  beginStap?: Stap;
  /** Alleen voor de visuele controle: een leerling die al binnen is. */
  voorbeeld?: {
    naam: string;
    groep: string;
    email?: string;
    stand: Stand;
    klaar?: { adres: string; mail: MailStatus };
  };
}) {
  const [stap, setStap] = useState<Stap>(beginStap);
  const [toegang, setToegang] = useState("");
  const [poortCode, setPoortCode] = useState("");
  const [groepId, setGroepId] = useState("");
  const [groepNaam, setGroepNaam] = useState(voorbeeld?.groep ?? "");
  const [code, setCode] = useState("");
  const [naam, setNaam] = useState("");
  const [email, setEmail] = useState(voorbeeld?.email ?? "");
  const [klaarInfo, setKlaarInfo] = useState<{ adres: string; mail: MailStatus } | null>(
    voorbeeld?.klaar ?? null,
  );
  const [melding, setMelding] = useState<string | null>(null);
  const [suggesties, setSuggesties] = useState<{ id: string; naam: string }[]>([]);
  const [wachtOpMail, setWachtOpMail] = useState<{ id: string; naam: string; adres: string } | null>(null);
  const [mailCode, setMailCode] = useState("");
  const [deelnemer, setDeelnemer] = useState<{ id: string; claim: string; naam: string } | null>(
    voorbeeld ? { id: "voorbeeld", claim: "voorbeeld", naam: voorbeeld.naam } : null,
  );
  const [stand, setStand] = useState<Stand | null>(voorbeeld?.stand ?? null);
  const [bezig, start] = useTransition();
  // Keuzes die nog onderweg zijn naar de server. Bevestigen wacht daarop.
  const [opslaan, setOpslaan] = useState(0);
  const laatsteKeuze = useRef(0);

  function opnieuw() {
    setStap("wie");
    setDeelnemer(null);
    setStand(null);
    setSuggesties([]);
    setWachtOpMail(null);
    setMailCode("");
    setMelding(null);
    setNaam("");
    setCode("");
    setEmail("");
    setKlaarInfo(null);
  }

  /**
   * Bevestigen: de keuzes staan al vast, dit stuurt de bevestiging naar je
   * mail en laat het overzicht zien.
   */
  async function bevestig() {
    if (!deelnemer) return;
    setMelding(null);
    const uitkomst = await bevestigInschrijvingAction({
      slug,
      toegang,
      deelnemerId: deelnemer.id,
      claim: deelnemer.claim,
      email,
    });
    if (!uitkomst.ok) {
      setMelding(uitkomst.reden);
      return;
    }
    setKlaarInfo({ adres: uitkomst.adres, mail: uitkomst.mail });
    setStand((huidig) => (huidig ? { ...huidig, bevestiging: uitkomst.planning } : huidig));
    setStap("klaar");
  }

  /**
   * De toegangscode van de dag.
   *
   * Eén code voor de hele school. Hij wordt bij elke volgende stap opnieuw
   * meegestuurd en opnieuw gecontroleerd, dus hij blijft hier staan.
   */
  async function doePoort() {
    setMelding(null);
    const uitkomst = await poortAction({ slug, code: poortCode });

    if (uitkomst.ok) {
      setToegang(poortCode);
      setStap("wie");
      return;
    }

    if (uitkomst.reden === "tevaak") {
      setMelding("Even wachten. Er zijn te veel pogingen gedaan. Probeer het over tien minuten opnieuw.");
      return;
    }
    if (uitkomst.reden === "uit") {
      setMelding("Voor deze dag staat nog geen toegangscode klaar. Vraag je docent om hem op te vragen bij ons.");
      return;
    }
    if (uitkomst.reden === "dicht") {
      setMelding("De inschrijving is inmiddels gesloten.");
      return;
    }
    setMelding("Deze toegangscode klopt niet. Kijk hem nog een keer na bij je docent.");
  }

  /** De naam opzoeken om een cijfercode naar de schoolmail te sturen. */
  async function zoekVoorMail() {
    setMelding(null);
    setSuggesties([]);

    const uitkomst = await mailZoekAction({ slug, toegang, groepId, naam });

    if (uitkomst.soort === "verificatie") {
      await vraagMailCode(uitkomst.deelnemerId, uitkomst.naam);
      return;
    }

    if (uitkomst.soort === "bijna" || uitkomst.soort === "meerdere") {
      setSuggesties(uitkomst.kandidaten);
      setMelding(
        uitkomst.soort === "meerdere"
          ? "Er staan meerdere leerlingen met deze naam in je klas. Vraag je docent welke jij bent."
          : "Bedoel je dit?",
      );
      return;
    }

    if (uitkomst.soort === "geen-adres") {
      setMelding("Van jou staat geen e-mailadres in de lijst. Vraag je docent om je in te schrijven.");
      return;
    }

    if (uitkomst.soort === "vrijgesteld") {
      setMelding(`${uitkomst.naam} hoeft zich niet in te schrijven voor deze dag.`);
      return;
    }

    if (uitkomst.soort === "tevaak") {
      setMelding("Even wachten. Er zijn te veel pogingen gedaan. Probeer het over tien minuten opnieuw.");
      return;
    }

    if (uitkomst.soort === "dicht" || uitkomst.soort === "poort") {
      setMelding("De inschrijving is inmiddels gesloten.");
      return;
    }

    setMelding(
      "Deze naam staat niet in de lijst van deze klas. Typ je naam zoals hij op school bekend is, of vraag je docent.",
    );
  }

  /** De cijfercode laten versturen naar het adres dat de school van je heeft. */
  async function vraagMailCode(id: string, wie: string) {
    setMelding(null);
    const uitkomst = await vraagCodeAction({ slug, toegang, deelnemerId: id });

    if (!uitkomst.ok) {
      setMelding(uitkomst.reden);
      return;
    }

    setSuggesties([]);
    setWachtOpMail({ id, naam: wie, adres: uitkomst.adres });
    setMailCode("");
    setStap("mailcode");
  }

  /** De cijfercode uit de mail controleren. */
  async function bevestigMailCode() {
    if (!wachtOpMail) return;
    setMelding(null);

    const uitkomst = await bevestigCodeAction({
      slug,
      toegang,
      deelnemerId: wachtOpMail.id,
      code: mailCode,
    });

    if (!uitkomst.ok) {
      setMelding(uitkomst.reden);
      return;
    }

    setDeelnemer({ id: uitkomst.deelnemerId, claim: uitkomst.claim, naam: uitkomst.naam });
    setGroepNaam(uitkomst.groepNaam);
    setWachtOpMail(null);
    setStap("kiezen");
    await haalStand(uitkomst.deelnemerId, uitkomst.claim);
  }

  /**
   * Inloggen met de eigen code.
   *
   * Eén veld, en bij een fout één nuchtere melding. Geen hint over welke klas
   * of welke naam er wel bij een code hoort.
   */
  async function meldAanMetCode() {
    setMelding(null);

    const uitkomst = await codeAction({ slug, toegang, code });

    if (uitkomst.soort === "gevonden") {
      setDeelnemer({ id: uitkomst.deelnemerId, claim: uitkomst.claim, naam: uitkomst.naam });
      setGroepId(uitkomst.groepId);
      setGroepNaam(uitkomst.groepNaam);
      setStap("kiezen");
      await haalStand(uitkomst.deelnemerId, uitkomst.claim);
      return;
    }

    if (uitkomst.soort === "vrijgesteld") {
      setMelding(`${uitkomst.naam} hoeft zich niet in te schrijven voor deze dag.`);
      return;
    }

    if (uitkomst.soort === "tevaak") {
      setMelding("Even wachten. Er zijn te veel pogingen gedaan. Probeer het over tien minuten opnieuw.");
      return;
    }

    if (uitkomst.soort === "dicht" || uitkomst.soort === "poort") {
      setMelding("De inschrijving is inmiddels gesloten.");
      return;
    }

    setMelding("Deze code kennen we niet. Kijk hem nog een keer na, of vraag je mentor om een nieuwe.");
  }

  async function haalStand(id: string, claim: string) {
    setStand(await standAction({ slug, toegang, deelnemerId: id, claim }));
  }

  async function zoek() {
    setMelding(null);
    setSuggesties([]);

    const uitkomst = await zoekAction({ slug, toegang, groepId, naam });

    if (uitkomst.soort === "gevonden") {
      setDeelnemer({ id: uitkomst.deelnemerId, claim: uitkomst.claim, naam: uitkomst.naam });
      setGroepNaam(dag.groepen.find((groep) => groep.id === groepId)?.naam ?? "");
      setStap("kiezen");
      await haalStand(uitkomst.deelnemerId, uitkomst.claim);
      return;
    }

    if (uitkomst.soort === "bijna" || uitkomst.soort === "meerdere") {
      setSuggesties(uitkomst.kandidaten);
      setMelding(
        uitkomst.soort === "meerdere"
          ? "Er staan meerdere leerlingen met deze naam in je klas. Vraag je docent welke jij bent."
          : "Bedoel je dit?",
      );
      return;
    }

    if (uitkomst.soort === "vrijgesteld") {
      setMelding(`${uitkomst.naam} hoeft zich niet in te schrijven voor deze dag.`);
      return;
    }

    if (uitkomst.soort === "tevaak") {
      setMelding("Even wachten. Er zijn te veel pogingen gedaan. Probeer het over tien minuten opnieuw.");
      return;
    }

    if (uitkomst.soort === "dicht" || uitkomst.soort === "poort") {
      setMelding("De inschrijving is inmiddels gesloten.");
      return;
    }

    setMelding(
      "Deze naam staat niet in de lijst van deze klas. Typ je naam zoals hij op school bekend is, of vraag je docent.",
    );
  }

  async function kiesNaam(id: string) {
    const uitkomst = await bevestigNaamAction({ slug, toegang, groepId, deelnemerId: id });
    if (!uitkomst.ok) {
      setMelding("Dat lukte niet. Probeer het opnieuw.");
      return;
    }
    setSuggesties([]);
    setMelding(null);
    setDeelnemer({ id, claim: uitkomst.claim, naam: uitkomst.naam });
    setGroepNaam(dag.groepen.find((groep) => groep.id === groepId)?.naam ?? "");
    setStap("kiezen");
    await haalStand(id, uitkomst.claim);
  }

  async function kies(sessieId: string) {
    if (!deelnemer || !stand) return;
    setMelding(null);

    const vorige = stand;
    const volgnummer = ++laatsteKeuze.current;
    setStand({ ...stand, aanbod: kiesOpScherm(stand.aanbod, sessieId) });
    setOpslaan((aantal) => aantal + 1);

    try {
      const uitkomst = await kiesAction({
        slug,
        toegang,
        deelnemerId: deelnemer.id,
        claim: deelnemer.claim,
        sessieId,
      });
      // Alleen het antwoord op de laatste keuze telt; een trager antwoord op
      // een eerdere keuze mag het scherm niet terugzetten.
      if (volgnummer === laatsteKeuze.current) {
        if (uitkomst.stand) setStand(uitkomst.stand);
        else if (!uitkomst.ok) setStand(vorige);
      }
      if (!uitkomst.ok) setMelding(uitkomst.fout ?? "Dat lukte niet. Kies opnieuw.");
    } catch {
      if (volgnummer === laatsteKeuze.current) setStand(vorige);
      setMelding("Dat lukte niet. Kijk of je internet hebt en kies opnieuw.");
    } finally {
      setOpslaan((aantal) => aantal - 1);
    }
  }

  // Klaar is: in elke ronde waarin iets voor jouw klas draait, heb je gekozen.
  // Een ronde zonder aanbod houdt de knop niet tegen; die meldt de docent.
  const klaar = Boolean(stand) && telOpen(stand?.aanbod ?? []) === 0;

  const opNaam = dag.toegangswijze === "naam" || dag.toegangswijze === "schoolmail";
  // Op een schoolmaildag gaat de bevestiging naar het schooladres. Anders naar
  // het adres dat de leerling hier zelf invult.
  const eigenMail = dag.toegangswijze !== "schoolmail";
  const mailKlopt = !eigenMail || MAILVORM.test(email.trim());

  return (
    <div className="space-y-4">
      {stap === "poort" ? (
        <section className="rounded-card border border-line-soft bg-white p-5 shadow-card">
          {dag.gedeeldeCodeNodig ? (
            <>
              <h2 className="text-[22px]">Toegangscode van de dag</h2>
              <p className="mt-1 text-sm text-muted">
                Deze code heeft je docent gekregen. Hij is voor iedereen hetzelfde.
              </p>

              <div className="mt-4 flex flex-wrap items-end gap-3">
                <Field label="Toegangscode" htmlFor="poort" required>
                  <Input
                    id="poort"
                    value={poortCode}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className="max-w-56 font-mono text-lg uppercase tracking-[0.2em]"
                    placeholder="ABCD-2345"
                    onChange={(event) => setPoortCode(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && poortCode.trim().length >= 6) {
                        event.preventDefault();
                        start(() => void doePoort());
                      }
                    }}
                  />
                </Field>

                <Button
                  type="button"
                  variant="accent"
                  disabled={bezig || poortCode.trim().length < 6}
                  onClick={() => start(() => void doePoort())}
                >
                  {bezig ? "Bezig…" : "Verder"}
                </Button>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-[22px]">Nog even wachten</h2>
              <p className="mt-1 text-sm text-muted">
                Voor deze dag staat nog geen toegangscode klaar. Je docent krijgt hem van ons, samen met deze
                link.
              </p>
            </>
          )}

          {melding ? (
            <Alert tone="warning" className="mt-4">
              {melding}
            </Alert>
          ) : null}

          <Programma rondes={dag.rondes} />
        </section>
      ) : null}

      {stap === "wie" && dag.toegangswijze === "code" ? (
        <section className="rounded-card border border-line-soft bg-white p-5 shadow-card">
          <h2 className="text-[22px]">Vul je code in</h2>
          <p className="mt-1 text-sm text-muted">
            Je hebt een eigen code gekregen van je mentor. Daarmee zie je straks alleen jouw eigen
            inschrijving.
          </p>

          <div className="mt-4 space-y-3">
            <Field label="Jouw code" htmlFor="code" required>
              <Input
                id="code"
                value={code}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                inputMode="text"
                className="max-w-56 font-mono text-lg tracking-[0.2em] uppercase"
                placeholder="ABCD-2345"
                onChange={(event) => setCode(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && code.trim().length >= 6) {
                    event.preventDefault();
                    start(() => void meldAanMetCode());
                  }
                }}
              />
            </Field>

            <Button
              type="button"
              variant="accent"
              disabled={bezig || code.trim().length < 6}
              onClick={() => start(() => void meldAanMetCode())}
            >
              {bezig ? "Bezig…" : "Verder"}
            </Button>

            <p className="text-sm text-muted">
              Code kwijt? Vraag je mentor. Die heeft de lijst met codes.
            </p>
          </div>

          {melding ? (
            <Alert tone="warning" className="mt-4">
              {melding}
            </Alert>
          ) : null}
        </section>
      ) : null}

      {stap === "wie" && opNaam ? (
        <section className="rounded-card border border-line-soft bg-white p-5 shadow-card">
          <h2 className="text-[22px]">Wie ben je?</h2>
          <p className="mt-1 text-sm text-muted">
            {dag.toegangswijze === "schoolmail"
              ? "Kies je klas en typ je naam zoals hij op school bekend is. Je krijgt daarna een cijfercode op je schoolmail."
              : "Kies je klas, typ je naam zoals hij op school bekend is en vul je e-mailadres in. Daar sturen we je bevestiging naartoe."}
          </p>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Klas" htmlFor="groep" required>
              <Select id="groep" value={groepId} onChange={(event) => setGroepId(event.target.value)}>
                <option value="">Kies je klas</option>
                {dag.groepen.map((groep) => (
                  <option key={groep.id} value={groep.id}>
                    {groep.naam}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Je naam" htmlFor="naam" required>
              <Input
                id="naam"
                value={naam}
                autoComplete="off"
                placeholder="Bijvoorbeeld Lissa van der Velde"
                onChange={(event) => setNaam(event.target.value)}
              />
            </Field>

            {eigenMail ? (
              <Field label="Je e-mailadres" htmlFor="email" required className="sm:col-span-2">
                <Input
                  id="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={email}
                  placeholder="naam@voorbeeld.nl"
                  onChange={(event) => setEmail(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && groepId && naam.trim().length >= 2 && mailKlopt) {
                      event.preventDefault();
                      start(() => void zoek());
                    }
                  }}
                />
              </Field>
            ) : null}
          </div>

          <Button
            type="button"
            variant="accent"
            className="mt-4"
            disabled={bezig || !groepId || naam.trim().length < 2 || !mailKlopt}
            onClick={() => start(() => void (dag.toegangswijze === "schoolmail" ? zoekVoorMail() : zoek()))}
          >
            {bezig ? "Bezig…" : "Verder"}
          </Button>

          {melding ? (
            <Alert tone={suggesties.length > 0 ? "info" : "warning"} className="mt-4">
              {melding}
            </Alert>
          ) : null}

          {suggesties.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-2">
              {suggesties.map((suggestie) => (
                <li key={suggestie.id}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={bezig}
                    onClick={() =>
                      start(() =>
                        void (dag.toegangswijze === "schoolmail"
                          ? vraagMailCode(suggestie.id, suggestie.naam)
                          : kiesNaam(suggestie.id)),
                      )
                    }
                  >
                    {suggestie.naam}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}

          {/*
            De achtervang.

            Niet iedereen komt bij zijn schoolmail: een vergeten wachtwoord, een
            account dat nog niet werkt, een telefoon zonder mail erop. Dan kan
            de mentor de persoonlijke code geven. Die is net zo veilig, want hij
            hoort bij precies één leerling. Staat weggeklapt, zodat het scherm
            voor de meeste leerlingen één vraag blijft.
          */}
          {dag.toegangswijze === "schoolmail" ? (
            <details className="mt-4">
              <summary className="cursor-pointer list-none text-sm font-semibold underline">
                Ik kan niet bij mijn schoolmail
              </summary>
              <div className="mt-3 space-y-3 border-l-2 border-accent pl-3">
                <p className="text-sm text-muted">
                  Vraag je mentor om je persoonlijke code. Daarmee kun je ook naar binnen.
                </p>
                <Field label="Jouw persoonlijke code" htmlFor="eigen_code">
                  <Input
                    id="eigen_code"
                    value={code}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className="max-w-56 font-mono text-lg uppercase tracking-[0.2em]"
                    placeholder="ABCD-2345"
                    onChange={(event) => setCode(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && code.trim().length >= 6) {
                        event.preventDefault();
                        start(() => void meldAanMetCode());
                      }
                    }}
                  />
                </Field>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={bezig || code.trim().length < 6}
                  onClick={() => start(() => void meldAanMetCode())}
                >
                  {bezig ? "Bezig…" : "Verder met mijn code"}
                </Button>
              </div>
            </details>
          ) : null}
        </section>
      ) : null}

      {/*
        De cijfercode uit de mail.

        Zes cijfers, een cijfertoetsenbord, en het adres half verborgen erbij.
        Dat laatste is belangrijk: zo ziet een leerling dat de mail naar zijn
        eigen schooladres is gegaan en niet naar dat van een klasgenoot.
      */}
      {stap === "mailcode" && wachtOpMail ? (
        <MailCodeKaart
          adres={wachtOpMail.adres}
          code={mailCode}
          bezig={bezig}
          melding={melding}
          onCode={setMailCode}
          onVerder={() => start(() => void bevestigMailCode())}
          onNogmaals={() => start(() => void vraagMailCode(wachtOpMail.id, wachtOpMail.naam))}
          onAnder={() => {
            setWachtOpMail(null);
            setMailCode("");
            setMelding(null);
            setStap("wie");
          }}
        />
      ) : null}

      {/*
        Kiezen, op één scherm.

        Per ronde één regel met een keuzelijst. Een keuze staat meteen vast,
        zodat niemand je plek inpikt terwijl je nog de rest kiest. Onderaan de
        knop Bevestigen: die wordt pas actief als elke ronde iets heeft.
      */}
      {stap === "kiezen" && deelnemer ? (
        <section className="overflow-hidden rounded-card border border-line-soft bg-white shadow-card">
          <div className="flex items-center justify-between gap-3 bg-ink px-4 py-3 text-white sm:px-5">
            <p className="min-w-0 truncate">
              <span className="font-display text-[18px] font-semibold">Hoi {deelnemer.naam.split(" ")[0]}</span>
              {groepNaam ? <span className="text-sm text-white/70"> · {groepNaam}</span> : null}
            </p>
            <button
              type="button"
              onClick={opnieuw}
              className="shrink-0 text-xs font-semibold text-white/70 underline underline-offset-4 hover:text-white"
            >
              Dit ben ik niet
            </button>
          </div>

          <ul className="divide-y divide-line-soft">
            {(stand?.aanbod ?? [])
              .filter((ronde) => !ronde.pauze)
              .map((ronde, index) => (
                <RondeRij key={ronde.id} ronde={ronde} nummer={index + 1} onKies={(sessieId) => void kies(sessieId)} />
              ))}
            {stand === null ? <li className="px-4 py-4 text-sm text-muted sm:px-5">Even laden…</li> : null}
          </ul>

          <div className="space-y-2 border-t border-line-soft bg-accent-wash px-4 py-3 sm:px-5">
            {melding ? <Alert tone="warning">{melding}</Alert> : null}
            <Button
              type="button"
              variant="accent"
              size="lg"
              className="w-full"
              disabled={bezig || opslaan > 0 || !klaar}
              onClick={() => start(() => void bevestig())}
            >
              {bezig ? "Bezig…" : opslaan > 0 ? "Opslaan…" : "Bevestigen"}
            </Button>
            <p className="text-center text-xs text-muted">
              {klaar
                ? eigenMail
                  ? `De bevestiging gaat naar ${email.trim()}.`
                  : "De bevestiging gaat naar je schoolmail."
                : "Kies in elke ronde een workshop."}
            </p>
          </div>
        </section>
      ) : null}

      {stap === "klaar" && deelnemer && stand?.bevestiging ? (
        <KlaarKaart
          bevestiging={stand.bevestiging}
          info={klaarInfo}
          onWijzig={() => {
            setMelding(null);
            setStap("kiezen");
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * Het programma van de dag, klein onder de toegangscode.
 *
 * Hier staat geen enkele naam en geen enkele keuze: alleen hoe laat de rondes
 * zijn en waar de pauze valt. Dat haalt de onzekerheid weg of je wel op de
 * goede pagina zit.
 */
export function Programma({ rondes }: { rondes: PubliekeDag["rondes"] }) {
  if (rondes.length === 0) return null;
  return (
    <div className="mt-5 rounded-card bg-surface-2 px-4 py-3">
      <h3 className="font-display text-xs font-semibold uppercase tracking-[0.12em] text-muted">
        Het programma
      </h3>
      <ul className="mt-1.5 space-y-0.5 text-sm">
        {rondes.filter((ronde) => !ronde.pauze).map((ronde) => (
          <li key={ronde.id} className="flex justify-between gap-4">
            <span className="font-medium">{ronde.label}</span>
            <span className="shrink-0 tabular-nums">
              {formatTime(ronde.begin)}–{formatTime(ronde.eind)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * De cijfercode uit de mail.
 *
 * Zes cijfers, een cijfertoetsenbord, en het adres half verborgen erbij. Dat
 * laatste is belangrijk: zo ziet een leerling dat de mail naar zijn eigen
 * schooladres is gegaan en niet naar dat van een klasgenoot.
 *
 * Los van de rest, zodat de visuele controle in tools/harness hem kan tonen
 * zonder dat er een echte mail de deur uit hoeft.
 */
export function MailCodeKaart({
  adres,
  code,
  bezig = false,
  melding = null,
  onCode,
  onVerder,
  onNogmaals,
  onAnder,
}: {
  adres: string;
  code: string;
  bezig?: boolean;
  melding?: string | null;
  onCode: (waarde: string) => void;
  onVerder: () => void;
  onNogmaals: () => void;
  onAnder: () => void;
}) {
  return (
    <section className="rounded-card border border-line-soft bg-white p-5 shadow-card">
      <h2 className="text-[22px]">Kijk in je mail</h2>
      <p className="mt-1 text-sm text-muted">
        We hebben een code van zes cijfers gestuurd naar {adres}. Hij is tien minuten geldig.
      </p>

      <div className="mt-4 space-y-3">
        <Field label="Code uit de mail" htmlFor="mailcode" required>
          <Input
            id="mailcode"
            value={code}
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={6}
            spellCheck={false}
            className="max-w-40 font-mono text-2xl tracking-[0.3em]"
            placeholder="123456"
            onChange={(event) => onCode(event.target.value.replace(/\D/g, ""))}
            onKeyDown={(event) => {
              if (event.key === "Enter" && code.length === 6) {
                event.preventDefault();
                onVerder();
              }
            }}
          />
        </Field>

        <Button type="button" variant="accent" disabled={bezig || code.length !== 6} onClick={onVerder}>
          {bezig ? "Bezig…" : "Verder"}
        </Button>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <button type="button" className="font-semibold underline" disabled={bezig} onClick={onNogmaals}>
            Stuur de code nog een keer
          </button>
          <button type="button" className="text-muted underline" onClick={onAnder}>
            Ik ben iemand anders
          </button>
        </div>
      </div>

      {melding ? (
        <Alert tone="warning" className="mt-4">
          {melding}
        </Alert>
      ) : null}
    </section>
  );
}

/**
 * Eén ronde als één regel, met een keuzelijst.
 *
 * Een keuzelijst is op een telefoon het kleinst en het duidelijkst: het
 * toestel laat zelf een lijst zien die je met je duim bedient. Wat vol is of
 * wat je al in een andere ronde doet, staat er wel in maar kan niet gekozen
 * worden. Weghalen zou verwarrender zijn.
 *
 * Pauzes staan hier niet: daar valt niets te kiezen.
 */
export function RondeRij({
  ronde,
  nummer,
  onKies,
}: {
  ronde: AanbodRonde;
  nummer: number;
  onKies: (sessieId: string) => void;
}) {
  const gekozen = ronde.mogelijkheden.find((optie) => optie.gekozen) ?? null;
  const id = `ronde-${ronde.id}`;

  return (
    <li className="flex items-center gap-2.5 px-3 py-2.5 sm:gap-3 sm:px-5">
      {/* Nummer en tijd naast elkaar, op één lijn met de keuze. */}
      <label htmlFor={id} className="flex shrink-0 items-center gap-2">
        <span
          aria-hidden
          className={`inline-flex size-7 items-center justify-center rounded-full font-display text-[14px] font-bold ${
            gekozen ? "bg-success text-white" : "bg-accent text-ink"
          }`}
        >
          {nummer}
        </span>
        <span className="sr-only">{ronde.label}</span>
        {/* Begin- en eindtijd onder elkaar, in een vaste breedte. */}
        <span className="w-10 text-sm leading-tight tabular-nums">
          <span className="block font-medium text-ink">{formatTime(ronde.begin)}</span>
          <span className="block text-xs text-muted">{formatTime(ronde.eind)}</span>
        </span>
      </label>

      {ronde.mogelijkheden.length === 0 ? (
        <p className="text-sm text-muted">Niets voor jouw klas. Laat het je docent weten.</p>
      ) : (
        // Een keuzelijst kort lange namen af. Daarom staat de naam als gewone
        // tekst die mag doorlopen op een tweede regel, met de echte keuzelijst
        // onzichtbaar eroverheen. Tikken opent dus gewoon de lijst van het
        // toestel, en de volledige naam blijft altijd leesbaar.
        <div className="relative min-w-0 flex-1">
          <select
            id={id}
            value={gekozen?.id ?? ""}
            className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
            onChange={(event) => {
              if (event.target.value) onKies(event.target.value);
            }}
          >
            {gekozen ? null : <option value="">Kies een workshop</option>}
            {ronde.mogelijkheden.map((optie) => {
              const vol = optie.vrij <= 0 && !optie.gekozen;
              const naam = `${optie.naam}${optie.label ? ` · ${optie.label}` : ""}${optie.ruimte ? ` (${optie.ruimte})` : ""}`;
              const staat = optie.gekozen ? "" : optie.alGekozen ? " (doe je al)" : vol ? " (vol)" : "";
              return (
                <option key={optie.id} value={optie.id} disabled={!optie.gekozen && (vol || optie.alGekozen)}>
                  {naam}
                  {staat}
                </option>
              );
            })}
          </select>
          <div
            aria-hidden
            className={`flex min-h-12 items-center rounded-2xl border py-2.5 pr-8 pl-3 text-[14px] leading-snug sm:pr-10 sm:pl-4 sm:text-[15px] peer-focus-visible:ring-2 peer-focus-visible:ring-accent ${
              gekozen ? "border-success bg-white font-semibold" : "border-line bg-surface-2 text-muted"
            }`}
          >
            <span className="min-w-0 break-words">
              {gekozen ? `${gekozen.naam}${gekozen.label ? ` · ${gekozen.label}` : ""}` : "Kies een workshop"}
              {gekozen?.ruimte ? (
                <span className="block text-xs font-normal text-muted">{gekozen.ruimte}</span>
              ) : null}
            </span>
            <ChevronDown className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted sm:right-3.5" />
          </div>
        </div>
      )}
    </li>
  );
}

/** Na Bevestigen: gelukt, en waar de mail naartoe ging. */
export function KlaarKaart({
  bevestiging,
  info,
  onWijzig,
}: {
  bevestiging: NonNullable<Stand["bevestiging"]>;
  info: { adres: string; mail: "verstuurd" | "al-verstuurd" | "uit" } | null;
  onWijzig: () => void;
}) {
  return (
    <section className="overflow-hidden rounded-card border border-line-soft bg-white shadow-card">
      <div className="flex items-center gap-3 bg-ink px-4 py-4 text-white sm:px-5">
        <span
          aria-hidden
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-xl font-bold text-ink"
        >
          ✓
        </span>
        <div className="min-w-0">
          <h2 className="text-[22px] leading-tight text-white">Je bent ingeschreven!</h2>
          <p className="text-sm text-white/75">
            {info?.mail === "uit"
              ? "De mail kon nu niet verstuurd worden, maar je inschrijving staat vast."
              : info
                ? `De bevestiging is gestuurd naar ${info.adres}.`
                : "Je inschrijving staat vast."}
          </p>
        </div>
      </div>

      <Bevestigingsblok bevestiging={bevestiging} />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft px-4 py-3 text-sm sm:px-5">
        <span className="text-muted">Zolang de inschrijving open staat, kun je nog wisselen.</span>
        <button type="button" onClick={onWijzig} className="font-semibold underline underline-offset-4">
          Keuze wijzigen
        </button>
      </div>
    </section>
  );
}

/** De persoonlijke planning, zoals die ook in de mail komt. */
export function Bevestigingsblok({ bevestiging }: { bevestiging: NonNullable<Stand["bevestiging"]> }) {
  const gekozen = bevestiging.rondes.filter((ronde) => ronde.workshop !== null);
  if (gekozen.length === 0) return null;

  const apps = gekozen.filter((ronde) => ronde.app !== null);
  const spullen = gekozen.filter((ronde) => ronde.spullen);

  return (
    <div className="px-4 py-3 sm:px-5">
      <p className="text-sm text-muted">
        {bevestiging.deelnemer} · {bevestiging.groep} · {formatShortDate(bevestiging.datum)}
        {bevestiging.locatie ? ` · ${bevestiging.locatie}` : ""}
      </p>

      {/*
        Drie vaste kolommen: tijd, workshop en lokaal. Op een telefoon blijft
        de tijd links staan en komt het lokaal onder de workshop, zodat er
        genoeg ruimte is voor lange namen.
      */}
      <div className="mt-3 overflow-hidden rounded-card border border-line-soft">
        <div className="hidden grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,8.5rem)] gap-x-4 bg-surface-2 px-3 py-1.5 text-xs font-semibold tracking-wide text-muted uppercase sm:grid">
          <span>Tijd</span>
          <span>Workshop</span>
          <span>Lokaal</span>
        </div>
        <ul className="divide-y divide-line-soft text-sm">
          {bevestiging.rondes.filter((ronde) => !ronde.pauze).map((ronde) => (
            <li
              key={ronde.label}
              className="grid grid-cols-[5.75rem_minmax(0,1fr)] gap-x-3 px-3 py-2 sm:grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,8.5rem)] sm:gap-x-4"
            >
              <span className="font-semibold tabular-nums">
                {formatTime(ronde.begin)}–{formatTime(ronde.eind)}
              </span>
              <span className="min-w-0">
                {ronde.workshop ? (
                  <>
                    <span className="block font-medium break-words">{ronde.workshop}</span>
                    {ronde.uitvoering ? <span className="block text-xs text-muted">{ronde.uitvoering}</span> : null}
                  </>
                ) : (
                  <span className="text-muted">Nog niets gekozen</span>
                )}
              </span>
              <span className="col-start-2 min-w-0 break-words text-muted sm:col-start-auto">
                {ronde.workshop && ronde.ruimte ? (
                  <>
                    <span className="sr-only">Lokaal: </span>
                    <MapPin aria-hidden className="mr-1 inline size-3.5 -translate-y-px sm:hidden" />
                    {ronde.ruimte}
                  </>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {apps.length > 0 ? (
        <div className="mt-3 rounded-card bg-accent-wash p-3 text-sm">
          <h3 className="font-semibold">Installeer dit vooraf</h3>
          {apps.map((ronde) => (
            <div key={ronde.label} className="mt-1">
              <p>
                <span className="font-semibold">{ronde.workshop}:</span> {ronde.app?.naam}
                {ronde.app?.uitleg ? <span className="text-muted"> · {ronde.app.uitleg}</span> : null}
              </p>
              <p className="flex flex-wrap gap-x-4">
                {ronde.app?.android ? (
                  <a className="font-semibold underline" href={ronde.app.android} rel="noreferrer noopener" target="_blank">
                    Android
                  </a>
                ) : null}
                {ronde.app?.ios ? (
                  <a className="font-semibold underline" href={ronde.app.ios} rel="noreferrer noopener" target="_blank">
                    iPhone
                  </a>
                ) : null}
                {ronde.app?.web ? (
                  <a className="font-semibold underline" href={ronde.app.web} rel="noreferrer noopener" target="_blank">
                    In de browser
                  </a>
                ) : null}
              </p>
            </div>
          ))}
        </div>
      ) : null}

      {spullen.length > 0 ? (
        <div className="mt-2 rounded-card bg-surface-2 p-3 text-sm">
          <h3 className="font-semibold">Neem mee</h3>
          <ul className="list-disc pl-5">
            {spullen.map((ronde) => (
              <li key={ronde.label}>
                {ronde.workshop}: {ronde.spullen}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
