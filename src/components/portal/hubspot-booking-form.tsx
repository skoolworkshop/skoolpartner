"use client";

import Script from "next/script";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Alert, Skeleton } from "@/components/ui/feedback";
import { vergelijkNaam } from "@/lib/bookings/parser/extract";

const TARGET_ID = "hubspot-new-booking-form";
const FORM_ID = "cf6c7f07-c534-4859-bc01-c79700b78330";

export type HubSpotBookingPrefill = {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  jobTitle?: string | null;
  organizationName?: string | null;
  cjpSchoolNumber?: string | null;
  address?: string | null;
  postalCode?: string | null;
  city?: string | null;
  website?: string | null;
  /** Het adres van de school, als voorstel voor de gewenste locatie. */
  locatie?: string | null;
};

/** Bij "Opnieuw aanvragen": de workshops en aantallen van een eerdere boeking. */
export type HerhaalGegevens = {
  workshops: string[];
  aantalPersonen?: number | null;
  locatie?: string | null;
  rondes?: number | null;
  duur?: number | null;
  aanvangstijd?: string | null;
  leerjaren?: string | null;
  toelichting?: string | null;
};

type FormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type HubSpotFormHandle =
  | HTMLElement
  | {
      0?: HTMLElement;
      get?(index: number): HTMLElement | undefined;
    };

const HUBSPOT_FIELD_NAMES: Record<keyof HubSpotBookingPrefill, string[]> = {
  firstName: ["firstname", "first_name", "voornaam"],
  lastName: ["lastname", "last_name", "achternaam"],
  email: ["email", "e_mail"],
  phone: ["phone", "mobilephone", "telefoonnummer", "telefoon"],
  jobTitle: ["jobtitle", "job_title", "functie"],
  organizationName: [
    "0-2/name",
    "company",
    "organization_name",
    "organisation_name",
    "naam_organisatie",
    "schoolnaam",
    "school",
  ],
  cjpSchoolNumber: [
    "0-2/cjp_nummer",
    "cjp_schoolnummer",
    "cjp_school_number",
    "cjp_nummer",
    "cjp_number",
  ],
  address: ["address", "street_address", "adres"],
  postalCode: ["zip", "postal_code", "postcode"],
  city: ["city", "plaats"],
  website: ["website", "website_url"],
  locatie: ["skw_aanvraag_locatie"],
};

/**
 * Het formulier zelf. HubSpot zet het in een iframe, en dan is het element uit
 * een ander venster: een instanceof-controle faalt dan. Daarom zoeken we het
 * gewoon op, eerst in het iframe en anders op de pagina.
 */
function resolveFormElement(form?: HubSpotFormHandle): HTMLElement | null {
  const iframe = document.querySelector<HTMLIFrameElement>(`#${TARGET_ID} iframe`);
  let binnenIframe: HTMLElement | null = null;
  try {
    binnenIframe = iframe?.contentDocument?.querySelector("form") ?? null;
  } catch {
    binnenIframe = null;
  }
  if (binnenIframe) return binnenIframe;
  const opPagina = document.querySelector<HTMLElement>(`#${TARGET_ID} form`);
  if (opPagina) return opPagina;
  if (!form) return null;
  if (typeof (form as HTMLElement).querySelector === "function") return form as HTMLElement;
  const handle = form as { 0?: HTMLElement; get?(index: number): HTMLElement | undefined };
  return handle.get?.(0) ?? handle[0] ?? null;
}

/**
 * HubSpot gebruikt interne veldnamen. Per gegeven proberen we de gangbare
 * Nederlandse en standaardnamen. De velden blijven gewone, bewerkbare inputs.
 */
function prefillForm(form: HubSpotFormHandle, values: HubSpotBookingPrefill) {
  const root = resolveFormElement(form);
  if (!root) return;

  for (const [key, names] of Object.entries(HUBSPOT_FIELD_NAMES) as [
    keyof HubSpotBookingPrefill,
    string[],
  ][]) {
    const value = values[key]?.trim();
    if (!value) continue;

    for (const name of names) {
      const field = root.querySelector<FormControl>(`[name="${name}"]`);
      if (!field) continue;
      zetWaarde(field, value);
      break;
    }
  }
}

/**
 * Zet een waarde zo dat ook het formulier van HubSpot hem oppikt. Een gewone
 * toewijzing ziet een React-formulier niet; de originele setter wel.
 */
function zetWaarde(field: FormControl, value: string) {
  // HubSpot zet het formulier in een iframe. De setter moet uit dat venster
  // komen, anders weigert de browser hem.
  const venster = (field.ownerDocument.defaultView ?? window) as Window & typeof globalThis;
  const soort = field.tagName.toLowerCase();
  const prototype =
    soort === "select"
      ? venster.HTMLSelectElement.prototype
      : soort === "textarea"
        ? venster.HTMLTextAreaElement.prototype
        : venster.HTMLInputElement.prototype;
  try {
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(field, value);
  } catch {
    field.value = value;
  }
  for (const naam of ["input", "change", "blur"]) {
    field.dispatchEvent(new venster.Event(naam, { bubbles: true }));
  }
}

function tekst(element: Element | null | undefined): string {
  return (element?.textContent ?? "").replace(/[*\s]+/g, " ").trim().toLowerCase();
}

/** Het veld bij een label, zoals "Aantal personen". De interne veldnaam kennen we niet. */
function veldBijLabel(root: HTMLElement, patroon: RegExp): FormControl | null {
  for (const label of root.querySelectorAll("label")) {
    if (!patroon.test(tekst(label))) continue;
    const doel = label.htmlFor ? root.querySelector<FormControl>(`[id="${label.htmlFor}"]`) : null;
    const veld =
      doel ??
      label
        .closest(".hs-form-field")
        ?.querySelector<FormControl>("input:not([type=checkbox]):not([type=radio]), select, textarea") ??
      null;
    if (veld) return veld;
  }
  return null;
}

/** Vult het formulier met een eerdere boeking. Alles blijft gewoon aan te passen. */
function vulHerhaling(form: HubSpotFormHandle, herhaling: HerhaalGegevens) {
  const root = resolveFormElement(form);
  if (!root) return;

  // Elk vakje opnieuw opzoeken: na een klik tekent HubSpot de lijst opnieuw.
  for (const gezocht of new Set(herhaling.workshops.map(vergelijkNaam))) {
    try {
      const vakje = [...root.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].find(
        (kandidaat) => vergelijkNaam(kandidaat.value || tekst(kandidaat.closest("label"))) === gezocht
      );
      if (vakje && !vakje.checked) vakje.click();
    } catch {
      // Eén vakje dat niet lukt, mag de rest niet tegenhouden.
    }
  }

  const velden: [string, RegExp, string | null][] = [
    ["skw_aanvraag_aantal_personen", /aantal personen|aantal deelnemers/, herhaling.aantalPersonen ? String(herhaling.aantalPersonen) : null],
    ["skw_aanvraag_locatie", /locatie/, herhaling.locatie ?? null],
    ["skw_aanvraag_duur", /duur/, herhaling.duur ? String(herhaling.duur) : null],
    ["skw_aanvraag_rondes", /workshoprondes/, herhaling.rondes ? String(herhaling.rondes) : null],
    ["skw_aanvraag_aanvangstijd", /aanvangstijd/, herhaling.aanvangstijd ?? null],
    ["0-2/leerjaar", /leerjaar/, herhaling.leerjaren ?? null],
    ["0-2/toelichting", /toelichting/, herhaling.toelichting ?? null],
  ];
  for (const [naam, patroon, waarde] of velden) {
    if (!waarde) continue;
    try {
      const veld = root.querySelector<FormControl>(`[name="${naam}"]`) ?? veldBijLabel(root, patroon);
      if (!veld || veld.value) continue;
      if (veld.tagName.toLowerCase() === "select") {
        // Een keuzelijst: kies de optie met dat getal.
        const optie = [...(veld as HTMLSelectElement).options].find((o) => o.value.trim() === waarde || o.text.trim() === waarde);
        if (optie) zetWaarde(veld, optie.value);
      } else {
        zetWaarde(veld, waarde);
      }
    } catch {
      // Lukt een veld niet, dan vult de klant het zelf in.
    }
  }
}

type HubSpotWindow = Window & {
  hbspt?: {
    forms: {
      create(config: {
        region: "eu1";
        portalId: string;
        formId: string;
        target: string;
        locale?: "nl";
        onFormReady?(form: HubSpotFormHandle): void;
        onFormSubmitted?(): void;
      }): void;
    };
  };
};

export function HubSpotBookingForm({
  prefill,
  herhaling,
}: {
  prefill: HubSpotBookingPrefill;
  herhaling?: HerhaalGegevens | null;
}) {
  const router = useRouter();
  const created = useRef(false);
  const ready = useRef(false);
  const submitted = useRef(false);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  const showThankYouPage = useCallback(() => {
    if (submitted.current) return;
    submitted.current = true;
    router.push("/nieuwe-boeking/bedankt");
  }, [router]);

  const createForm = useCallback(() => {
    const hubspot = (window as HubSpotWindow).hbspt;
    if (!hubspot || created.current) return;

    const target = document.getElementById(TARGET_ID);
    if (!target) return;
    target.replaceChildren();

    try {
      hubspot.forms.create({
        region: "eu1",
        portalId: "144599131",
        formId: FORM_ID,
        target: `#${TARGET_ID}`,
        locale: "nl",
        onFormReady: (form) => {
          try {
            prefillForm(form, prefill);
            if (herhaling) {
              vulHerhaling(form, herhaling);
              // Nog een keer na een tel: HubSpot tekent soms opnieuw. Dubbel
              // vullen kan geen kwaad, er wordt alleen aangevuld wat leeg is.
              window.setTimeout(() => {
                prefillForm(form, prefill);
                vulHerhaling(form, herhaling);
              }, 400);
            }
          } catch {
            // Lukt vooraf invullen niet, dan blijft het formulier gewoon bruikbaar.
          }
          ready.current = true;
          setStatus("ready");
        },
        onFormSubmitted: showThankYouPage,
      });
      created.current = true;
    } catch {
      setStatus("error");
    }
  }, [prefill, herhaling, showThankYouPage]);

  useEffect(() => {
    // HubSpot verstuurt dit bericht pas nadat de inzending is opgeslagen.
    // De globale listener is een betrouwbare aanvulling op de embed-callback,
    // onder andere wanneer HubSpot het formulier in een iframe rendert.
    function onHubSpotMessage(event: MessageEvent) {
      const data = event.data as { type?: string; eventName?: string; id?: string } | null;
      if (
        data?.type === "hsFormCallback" &&
        data.eventName === "onFormSubmitted" &&
        data.id === FORM_ID
      ) {
        showThankYouPage();
      }
    }

    window.addEventListener("message", onHubSpotMessage);
    return () => window.removeEventListener("message", onHubSpotMessage);
  }, [showThankYouPage]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      if (!ready.current) setStatus("error");
    }, 12_000);
    return () => window.clearTimeout(timeout);
  }, []);

  return (
    <>
      <Script
        src="https://js-eu1.hsforms.net/forms/embed/v2.js"
        strategy="afterInteractive"
        onReady={createForm}
        onError={() => setStatus("error")}
      />

      {status === "loading" ? (
        <div className="space-y-3" aria-label="Aanvraagformulier wordt geladen">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ) : null}

      {status === "error" ? (
        <Alert tone="danger" title="Het aanvraagformulier kon niet worden geladen">
          Controleer uw internetverbinding of probeer het over een paar minuten opnieuw. Schakel
          zo nodig uw advertentie- of trackingblokkering tijdelijk uit voor SkoolPartner.
        </Alert>
      ) : null}

      <div
        id={TARGET_ID}
        className="hubspot-booking-form min-w-0 max-w-full overflow-hidden [&_iframe]:max-w-full"
        aria-live="polite"
      />
    </>
  );
}
