"use client";

import * as React from "react";
import { Check, CheckCircle2, CloudOff, Loader2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { Aanwezigheid } from "@/lib/inschrijving/cellen";
import {
  faseVan,
  startRonde,
  tel,
  type Fase,
  type PresentieIndeling,
  type PresentieRonde,
} from "@/lib/inschrijving/presentie";
import { cn } from "@/lib/utils";

/**
 * De digitale presentielijst op een telefoon, tablet of laptop.
 *
 * HOE OPSLAAN WERKT
 *
 *   Elke tik is meteen zichtbaar en gaat op de achtergrond naar de server.
 *   Lukt dat niet, bijvoorbeeld omdat het wifi in de gymzaal wegvalt, dan
 *   blijft de wijziging in een wachtrij staan, ook in de browser zelf, en
 *   wordt het steeds opnieuw geprobeerd. Onderin staat altijd of alles is
 *   opgeslagen. Wie de pagina sluit terwijl er nog iets wacht, krijgt een
 *   waarschuwing van de browser.
 *
 *   Bij elke wijziging gaat mee wat het scherm liet zien. Heeft een collega
 *   op een ander toestel het intussen anders gezet, dan wint de server en
 *   ziet deze docent wat er nu staat. Niemand overschrijft ongemerkt een
 *   ander.
 */

export type AftekenAntwoord =
  | { ok: true; status: Aanwezigheid | null }
  | { ok: false; reden: "conflict"; status: Aanwezigheid | null }
  | { ok: false; reden: "niet_toegestaan" | "fout" | "verlopen" };

export interface PresentieActies {
  tekenAf: (invoer: {
    sessieId: string;
    deelnemerId: string;
    status: Aanwezigheid | null;
    verwacht: Aanwezigheid | null;
  }) => Promise<AftekenAntwoord>;
  rest: (sessieId: string) => Promise<{ ok: true; aantal: number } | { ok: false; verlopen?: boolean }>;
  ververs: () => Promise<PresentieIndeling | null>;
}

type Status = Aanwezigheid | null;

interface Wijziging {
  soort: "teken";
  sessieId: string;
  deelnemerId: string;
  status: Status;
  /** Wat de server had toen er werd getikt. */
  verwacht: Status;
}
interface Rest {
  soort: "rest";
  sessieId: string;
}
type Taak = Wijziging | Rest;

const sleutelVan = (sessieId: string, deelnemerId: string) => `${sessieId}:${deelnemerId}`;

/**
 * Hoe lang een niet verzonden wijziging op het toestel mag blijven. Daarna is
 * de activiteit voorbij en de link verlopen, en wordt hij weggegooid.
 *
 * Er staan alleen nummers in (welke uitvoering, welke leerling, welke keuze),
 * geen namen. Zodra alles is opgeslagen, wordt het meteen verwijderd.
 */
const BEWAAR_MS = 48 * 60 * 60 * 1000;

function leesBewaard(waarde: string | null): Taak[] | null {
  if (!waarde) return null;
  try {
    const gelezen = JSON.parse(waarde) as { bewaardOp?: number; taken?: Taak[] };
    if (typeof gelezen?.bewaardOp !== "number" || !Array.isArray(gelezen.taken)) return null;
    if (Date.now() - gelezen.bewaardOp > BEWAAR_MS) return null;
    return gelezen.taken;
  } catch {
    return null;
  }
}

function bevestigdeStanden(indeling: PresentieIndeling): Record<string, Status> {
  const uit: Record<string, Status> = {};
  for (const ronde of indeling.rondes) {
    for (const deelnemer of ronde.deelnemers) uit[sleutelVan(ronde.sessieId, deelnemer.id)] = deelnemer.status;
  }
  return uit;
}

const FASE_LABEL: Record<Fase, string> = { bezig: "Nu bezig", straks: "Straks", voorbij: "Voorbij" };

export function PresentieLijst({
  dag,
  indeling: begin,
  nu,
  acties,
  opslagSleutel,
}: {
  dag: { naam: string; organisatie: string; datum: string; datumTekst: string; locatie: string | null };
  indeling: PresentieIndeling;
  /** Datum en tijd in Nederland bij het laden, als "jjjj-mm-dd" en "uu:mm". */
  nu: { datum: string; tijd: string };
  acties: PresentieActies;
  /** Waaronder de wachtrij in de browser wordt bewaard. Geen geheim. */
  opslagSleutel: string;
}) {
  const [indeling, setIndeling] = React.useState(begin);
  const [server, setServer] = React.useState<Record<string, Status>>(() => bevestigdeStanden(begin));
  const [wachtrij, setWachtrij] = React.useState<Taak[]>([]);
  const [verbinding, setVerbinding] = React.useState<"ok" | "bezig" | "offline">("ok");
  const [verlopen, setVerlopen] = React.useState(false);
  const [melding, setMelding] = React.useState<string | null>(null);
  const [gekozen, setGekozen] = React.useState(() => startRonde(begin.rondes, dag.datum, nu));
  const [bevestigRest, setBevestigRest] = React.useState(false);
  const [klok, setKlok] = React.useState(nu);

  const wachtrijRef = React.useRef<Taak[]>([]);
  const bezigRef = React.useRef(false);
  const geladenRef = React.useRef(false);
  const opslag = `skp-presentie:${opslagSleutel}`;

  // De wachtrij uit een eerder bezoek terughalen, bijvoorbeeld na een herstart van de telefoon.
  // Net na het laden, zodat de pagina eerst gewoon kan opbouwen.
  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        // Opruimen: wachtrijen van andere lijsten op dit toestel die te oud
        // zijn, of in een oude vorm. Er blijft niets onnodig achter.
        for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
          const sleutel = window.localStorage.key(index);
          if (!sleutel?.startsWith("skp-presentie:")) continue;
          const oud = leesBewaard(window.localStorage.getItem(sleutel));
          if (!oud) window.localStorage.removeItem(sleutel);
        }
        const bewaard = leesBewaard(window.localStorage.getItem(opslag));
        if (bewaard && bewaard.length > 0) {
          wachtrijRef.current = [...bewaard, ...wachtrijRef.current];
          setWachtrij(wachtrijRef.current);
        }
      } catch {
        // Geen opslag in de browser: dan alleen in het geheugen.
      }
      geladenRef.current = true;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [opslag]);

  const zetWachtrij = React.useCallback(
    (taken: Taak[]) => {
      wachtrijRef.current = taken;
      setWachtrij(taken);
      if (!geladenRef.current) return;
      try {
        if (taken.length > 0) {
          window.localStorage.setItem(opslag, JSON.stringify({ bewaardOp: Date.now(), taken }));
        } else {
          window.localStorage.removeItem(opslag);
        }
      } catch {
        // Zie hierboven.
      }
    },
    [opslag],
  );

  const ververs = React.useCallback(async () => {
    try {
      const nieuw = await acties.ververs();
      if (!nieuw) {
        setVerlopen(true);
        return;
      }
      setIndeling(nieuw);
      setServer(bevestigdeStanden(nieuw));
      if (wachtrijRef.current.length === 0) setVerbinding("ok");
    } catch {
      setVerbinding("offline");
    }
  }, [acties]);

  // De wachtrij afwerken, één taak tegelijk, in volgorde.
  const verwerk = React.useCallback(async () => {
    if (bezigRef.current) return;
    bezigRef.current = true;
    try {
      let restGedaan = false;
      while (wachtrijRef.current.length > 0) {
        const taak = wachtrijRef.current[0];
        setVerbinding("bezig");
        try {
          if (taak.soort === "teken") {
            const antwoord = await acties.tekenAf(taak);
            if (antwoord.ok) {
              setServer((oud) => ({ ...oud, [sleutelVan(taak.sessieId, taak.deelnemerId)]: antwoord.status }));
            } else if (antwoord.reden === "conflict") {
              setServer((oud) => ({ ...oud, [sleutelVan(taak.sessieId, taak.deelnemerId)]: antwoord.status }));
              setMelding("Iemand anders had deze leerling al afgetekend. De lijst toont nu wat er is opgeslagen.");
            } else if (antwoord.reden === "verlopen") {
              setVerlopen(true);
              zetWachtrij([]);
              break;
            } else {
              setMelding("Een wijziging kon niet worden opgeslagen. Ververs de pagina en probeer het opnieuw.");
            }
          } else {
            const antwoord = await acties.rest(taak.sessieId);
            if (!antwoord.ok && antwoord.verlopen) {
              setVerlopen(true);
              zetWachtrij([]);
              break;
            }
            restGedaan = true;
          }
          zetWachtrij(wachtrijRef.current.slice(1));
        } catch {
          // Geen verbinding of de server reageert niet: later opnieuw.
          setVerbinding("offline");
          return;
        }
      }
      setVerbinding("ok");
      if (restGedaan) await ververs();
    } finally {
      bezigRef.current = false;
    }
  }, [acties, ververs, zetWachtrij]);

  React.useEffect(() => {
    if (wachtrij.length > 0) void verwerk();
  }, [wachtrij, verwerk]);

  // Opnieuw proberen: bij weer online, en elke vijf seconden zolang er iets wacht.
  React.useEffect(() => {
    const opnieuw = () => void verwerk();
    window.addEventListener("online", opnieuw);
    const timer = window.setInterval(() => {
      if (wachtrijRef.current.length > 0) void verwerk();
    }, 5000);
    return () => {
      window.removeEventListener("online", opnieuw);
      window.clearInterval(timer);
    };
  }, [verwerk]);

  // Meekijken: elke vijftien seconden de stand van collega's ophalen, als er niets wacht.
  React.useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && wachtrijRef.current.length === 0 && !bezigRef.current) {
        void ververs();
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [ververs]);

  // De klok, voor "nu bezig". Eens per minuut is genoeg.
  React.useEffect(() => {
    const timer = window.setInterval(() => {
      const delen = new Intl.DateTimeFormat("nl-NL", {
        timeZone: "Europe/Amsterdam",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(new Date());
      const deel = (type: string) => delen.find((stuk) => stuk.type === type)?.value ?? "00";
      setKlok({ datum: `${deel("year")}-${deel("month")}-${deel("day")}`, tijd: `${deel("hour")}:${deel("minute")}` });
    }, 60000);
    return () => window.clearInterval(timer);
  }, []);

  // Niet ongemerkt weggaan terwijl er nog iets wacht.
  React.useEffect(() => {
    const waarschuw = (event: BeforeUnloadEvent) => {
      if (wachtrijRef.current.length === 0) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", waarschuw);
    return () => window.removeEventListener("beforeunload", waarschuw);
  }, []);

  // Wat het scherm toont: de server, met daaroverheen wat nog onderweg is.
  const wachtend = React.useMemo(() => {
    const kaart = new Map<string, Status>();
    const restRondes = new Set<string>();
    for (const taak of wachtrij) {
      if (taak.soort === "teken") kaart.set(sleutelVan(taak.sessieId, taak.deelnemerId), taak.status);
      else restRondes.add(taak.sessieId);
    }
    return { kaart, restRondes };
  }, [wachtrij]);

  const statusVan = React.useCallback(
    (sessieId: string, deelnemerId: string): Status => {
      const sleutel = sleutelVan(sessieId, deelnemerId);
      if (wachtend.kaart.has(sleutel)) return wachtend.kaart.get(sleutel) ?? null;
      const bevestigd = server[sleutel] ?? null;
      if (bevestigd === null && wachtend.restRondes.has(sessieId)) return "aanwezig";
      return bevestigd;
    },
    [server, wachtend],
  );

  const tellingVan = (ronde: PresentieRonde) =>
    tel(ronde.deelnemers.map((deelnemer) => ({ status: statusVan(ronde.sessieId, deelnemer.id) })));

  const zet = (ronde: PresentieRonde, deelnemerId: string, keuze: Aanwezigheid) => {
    setMelding(null);
    const huidig = statusVan(ronde.sessieId, deelnemerId);
    // Nog een keer op dezelfde knop: terug naar niet afgetekend.
    const nieuw: Status = huidig === keuze ? null : keuze;
    const sleutel = sleutelVan(ronde.sessieId, deelnemerId);
    const al = wachtrijRef.current.find(
      (taak): taak is Wijziging => taak.soort === "teken" && sleutelVan(taak.sessieId, taak.deelnemerId) === sleutel,
    );
    if (al && wachtrijRef.current[0] !== al) {
      // Nog niet onderweg: samenvoegen, met de oorspronkelijke verwachting.
      zetWachtrij(wachtrijRef.current.map((taak) => (taak === al ? { ...al, status: nieuw } : taak)));
      return;
    }
    const verwacht = al ? al.status : (server[sleutel] ?? null);
    zetWachtrij([
      ...wachtrijRef.current,
      { soort: "teken", sessieId: ronde.sessieId, deelnemerId, status: nieuw, verwacht },
    ]);
  };

  const zetRest = (ronde: PresentieRonde) => {
    setBevestigRest(false);
    setMelding(null);
    zetWachtrij([...wachtrijRef.current, { soort: "rest", sessieId: ronde.sessieId }]);
  };

  const ronde = indeling.rondes[Math.min(gekozen, indeling.rondes.length - 1)];
  const telling = ronde ? tellingVan(ronde) : null;
  const rondeWacht = ronde
    ? wachtrij.some((taak) => taak.sessieId === ronde.sessieId)
    : false;
  const volgende = indeling.rondes[gekozen + 1] ?? null;

  if (verlopen) {
    return (
      <div className="rounded-card border border-line-soft bg-white p-5 shadow-card">
        <h2 className="text-[20px]">Deze presentielijst is niet meer beschikbaar</h2>
        <p className="mt-1 text-sm text-muted">
          De link is verlopen of vervangen. Vraag de organisator van de school of Skool Workshop om de nieuwe link.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-24">
      {/* De rondes van deze workshopindeling, op volgorde. */}
      <section aria-label="Rondes" className="space-y-2">
        {indeling.rondes.map((kandidaat, index) => {
          const t = tellingVan(kandidaat);
          const fase = faseVan(kandidaat, dag.datum, klok);
          const klaar = t.totaal > 0 && t.open === 0;
          const actief = index === gekozen;
          return (
            <button
              key={kandidaat.sessieId}
              type="button"
              onClick={() => {
                setGekozen(index);
                setBevestigRest(false);
              }}
              aria-current={actief ? "true" : undefined}
              className={cn(
                "grid w-full grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-3 rounded-card border bg-white px-3 py-2.5 text-left transition-colors",
                actief ? "border-ink ring-1 ring-ink" : "border-line-soft hover:border-line",
              )}
            >
              <span
                className={cn(
                  "flex size-9 items-center justify-center rounded-pill font-display text-[15px] font-bold tabular-nums",
                  klaar ? "bg-success text-white" : fase === "bezig" ? "bg-accent text-ink" : "bg-surface-3 text-ink",
                )}
                aria-hidden
              >
                {klaar ? <Check className="size-4" strokeWidth={3} /> : kandidaat.nummer}
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold">
                  Ronde {kandidaat.nummer}{" "}
                  <span className="whitespace-nowrap font-normal tabular-nums text-muted">
                    · {kandidaat.begin}–{kandidaat.eind}
                  </span>
                </span>
                <span className="block text-xs break-words text-muted">
                  {/* De workshop staat al bovenaan; alleen als hij per ronde anders is, hier ook. */}
                  {[kandidaat.workshop === indeling.naam ? null : kandidaat.workshop, kandidaat.ruimte, `${t.totaal} ${t.totaal === 1 ? "leerling" : "leerlingen"}`]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span className="flex flex-col items-end gap-1">
                <span
                  className={cn(
                    "rounded-pill px-2 py-0.5 text-[11px] font-semibold",
                    klaar
                      ? "bg-success-wash text-success"
                      : fase === "bezig"
                        ? "bg-accent-wash text-accent-strong"
                        : "bg-surface-3 text-muted",
                  )}
                >
                  {klaar ? "Afgetekend" : FASE_LABEL[fase]}
                </span>
                <span className="text-xs tabular-nums text-muted">
                  {t.totaal - t.open}/{t.totaal}
                </span>
              </span>
            </button>
          );
        })}
      </section>

      {ronde && telling ? (
        <section aria-label={`Ronde ${ronde.nummer}`} className="overflow-hidden rounded-card border border-line-soft bg-white shadow-card">
          <header className="space-y-3 border-b border-line-soft px-4 py-4 sm:px-5">
            <div>
              <h2 className="text-[20px] leading-tight">
                Ronde {ronde.nummer} <span className="font-normal text-muted tabular-nums">· {ronde.begin}–{ronde.eind}</span>
              </h2>
              <p className="text-sm text-muted">{[ronde.workshop, ronde.ruimte].filter(Boolean).join(" · ")}</p>
            </div>
            <dl className="grid grid-cols-4 gap-2 text-center">
              {[
                { label: "Totaal", waarde: telling.totaal, stijl: "bg-surface-2 text-ink" },
                { label: "Aanwezig", waarde: telling.aanwezig, stijl: "bg-success-wash text-success" },
                { label: "Afwezig", waarde: telling.afwezig, stijl: "bg-danger-wash text-danger" },
                { label: "Nog niet", waarde: telling.open, stijl: "bg-surface-2 text-muted" },
              ].map((vak) => (
                <div key={vak.label} className={cn("rounded-[10px] px-1 py-2", vak.stijl)}>
                  <dt className="text-[11px] font-semibold uppercase tracking-wide">{vak.label}</dt>
                  <dd className="font-display text-[22px] font-bold leading-tight tabular-nums">{vak.waarde}</dd>
                </div>
              ))}
            </dl>
            <div
              className="flex h-2 w-full overflow-hidden rounded-pill bg-surface-3"
              role="img"
              aria-label={`${telling.aanwezig} aanwezig, ${telling.afwezig} afwezig, ${telling.open} nog niet afgetekend`}
            >
              <span className="h-full bg-success" style={{ width: `${(telling.aanwezig / Math.max(1, telling.totaal)) * 100}%` }} />
              <span className="h-full bg-danger" style={{ width: `${(telling.afwezig / Math.max(1, telling.totaal)) * 100}%` }} />
            </div>

            {telling.open > 0 ? (
              bevestigRest ? (
                <div className="flex flex-wrap items-center gap-2 rounded-[10px] bg-surface-2 p-3">
                  <p className="min-w-0 flex-1 text-sm">
                    {telling.open === 1 ? "1 leerling" : `${telling.open} leerlingen`} op aanwezig zetten? Afwezigen blijven afwezig.
                  </p>
                  <Button size="sm" variant="ink" onClick={() => zetRest(ronde)}>
                    Ja, aanwezig
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setBevestigRest(false)}>
                    Annuleren
                  </Button>
                </div>
              ) : (
                <Button size="sm" variant="secondary" className="w-full sm:w-auto" onClick={() => setBevestigRest(true)}>
                  <Check className="size-4 text-success" strokeWidth={3} aria-hidden />
                  Overige leerlingen aanwezig
                </Button>
              )
            ) : null}
          </header>

          {telling.open === 0 && telling.totaal > 0 && !rondeWacht ? (
            <div className="flex flex-wrap items-center gap-3 border-b border-line-soft bg-success-wash px-4 py-3 sm:px-5">
              <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden />
              <p className="min-w-0 flex-1 text-sm font-semibold text-success">
                Ronde {ronde.nummer} is helemaal afgetekend en opgeslagen.
              </p>
              {volgende ? (
                <Button size="sm" variant="ink" onClick={() => setGekozen(gekozen + 1)}>
                  Naar ronde {volgende.nummer}
                </Button>
              ) : null}
            </div>
          ) : null}

          {ronde.deelnemers.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted sm:px-5">In deze ronde zit nog niemand in deze workshop.</p>
          ) : (
            <ul className="divide-y divide-line-soft">
              {ronde.deelnemers.map((deelnemer) => {
                const status = statusVan(ronde.sessieId, deelnemer.id);
                const sleutel = sleutelVan(ronde.sessieId, deelnemer.id);
                const onderweg = wachtend.kaart.has(sleutel);
                return (
                  <li
                    key={deelnemer.id}
                    className={cn(
                      "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 sm:px-5",
                      status === "aanwezig" && "bg-success-wash/60",
                      status === "afwezig" && "bg-danger-wash/60",
                    )}
                  >
                    <div className="min-w-0">
                      <p className="break-words font-medium leading-snug">{deelnemer.naam}</p>
                      <p className="text-xs text-muted">
                        {deelnemer.klas}
                        {onderweg ? (
                          <span className={verbinding === "offline" ? "text-danger" : ""}>
                            {verbinding === "offline" ? " · nog niet opgeslagen" : " · opslaan…"}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => zet(ronde, deelnemer.id, "aanwezig")}
                        aria-pressed={status === "aanwezig"}
                        aria-label={
                          status === "aanwezig"
                            ? `${deelnemer.naam}: aanwezig. Tik om terug te zetten naar niet afgetekend`
                            : `${deelnemer.naam} aanwezig`
                        }
                        className={cn(
                          "flex size-12 items-center justify-center rounded-[12px] border-2 transition-colors",
                          status === "aanwezig"
                            ? "border-success bg-success text-white"
                            : "border-line bg-white text-success hover:border-success",
                        )}
                      >
                        <Check className="size-6" strokeWidth={3} aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => zet(ronde, deelnemer.id, "afwezig")}
                        aria-pressed={status === "afwezig"}
                        aria-label={
                          status === "afwezig"
                            ? `${deelnemer.naam}: afwezig. Tik om terug te zetten naar niet afgetekend`
                            : `${deelnemer.naam} afwezig`
                        }
                        className={cn(
                          "flex size-12 items-center justify-center rounded-[12px] border-2 transition-colors",
                          status === "afwezig"
                            ? "border-danger bg-danger text-white"
                            : "border-line bg-white text-danger hover:border-danger",
                        )}
                      >
                        <X className="size-6" strokeWidth={3} aria-hidden />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      <p className="text-xs text-muted">
        Nogmaals tikken op een gekozen vinkje of kruisje zet de leerling terug naar niet afgetekend. Dit is de
        aanwezigheid tijdens de activiteit van {dag.organisatie ? `${dag.organisatie} en ` : ""}Skool Workshop, geen
        vervanging van de verzuimregistratie van de school. Deel deze link alleen met begeleiders van deze workshop.
      </p>

      {/* Altijd zichtbaar: is alles opgeslagen? */}
      <div
        role="status"
        aria-live="polite"
        className={cn(
          "fixed inset-x-0 bottom-0 z-20 border-t px-4 py-3 text-sm shadow-[0_-4px_16px_rgba(0,0,0,0.06)]",
          verbinding === "offline" ? "border-danger/30 bg-danger-wash text-danger" : "border-line-soft bg-white",
        )}
      >
        <div className="mx-auto flex w-full max-w-xl items-center gap-2">
          {verbinding === "offline" ? (
            <>
              <CloudOff className="size-4 shrink-0" aria-hidden />
              <span>
                Geen verbinding. {wachtrij.length === 1 ? "1 wijziging wordt" : `${wachtrij.length} wijzigingen worden`}{" "}
                opgeslagen zodra er weer internet is. Sluit deze pagina niet.
              </span>
            </>
          ) : wachtrij.length > 0 || verbinding === "bezig" ? (
            <>
              <Loader2 className="size-4 shrink-0 animate-spin text-muted motion-reduce:animate-none" aria-hidden />
              <span>Opslaan…</span>
            </>
          ) : melding ? (
            <span className="text-warning">{melding}</span>
          ) : (
            <>
              <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />
              <span>Alle wijzigingen zijn opgeslagen.</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
