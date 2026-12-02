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
};

/** Bij "Opnieuw aanvragen": de workshops en aantallen van een eerdere boeking. */
export type HerhaalGegevens = {
  workshops: string[];
  aantalPersonen?: number | null;
  locatie?: string | null;
  rondes?: number | null;
  duur?: number | null;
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
    "company",
    "organization_name",
    "organisation_name",
    "naam_organisatie",
    "schoolnaam",
    "school",
  ],
  cjpSchoolNumber: [
    "cjp_schoolnummer",
    "cjp_school_number",
    "cjp_nummer",
    "cjp_number",
  ],
  address: ["address", "street_address", "adres"],
  postalCode: ["zip", "postal_code", "postcode"],
  city: ["city", "plaats"],
  website: ["website", "website_url"],
};

function resolveFormElement(form: HubSpotFormHandle): HTMLElement | null {
  if (form instanceof HTMLElement) return form;
  return form.get?.(0) ?? form[0] ?? null;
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
  const prototype =
    field instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : field instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
  field.dispatchEvent(new Event("blur", { bubbles: true }));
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
      label.closest(".hs-form-field")?.querySelector<FormControl>("input:not([type=checkbox]):not([type=radio]), select, textarea") ??
      null;
    if (veld) return veld;
  }
  return null;
}

/** Vult het formulier met een eerdere boeking. Alles blijft gewoon aan te passen. */
function vulHerhaling(form: HubSpotFormHandle, herhaling: HerhaalGegevens) {
  const root = resolveFormElement(form);
  if (!root) return;

  const gewenst = new Set(herhaling.workshops.map(vergelijkNaam));
  for (const vakje of root.querySelectorAll<HTMLInputElement>("input[type=checkbox]")) {
    const naam = vergelijkNaam(tekst(vakje.closest("label")) || vakje.value);
    if (gewenst.has(naam) && !vakje.checked) vakje.click();
  }

  const velden: [RegExp, string | null][] = [
    [/aantal personen|aantal deelnemers/, herhaling.aantalPersonen ? String(herhaling.aantalPersonen) : null],
    [/locatie/, herhaling.locatie ?? null],
    [/duur/, herhaling.duur ? String(herhaling.duur) : null],
  ];
  for (const [patroon, waarde] of velden) {
    const veld = waarde ? veldBijLabel(root, patroon) : null;
    if (veld && waarde && !veld.value) zetWaarde(veld, waarde);
  }

  // Aantal rondes is een keuzelijst: kies de optie met dat getal.
  const rondes = herhaling.rondes ? veldBijLabel(root, /workshoprondes|rondes/) : null;
  if (rondes instanceof HTMLSelectElement && herhaling.rondes) {
    const optie = [...rondes.options].find(
      (o) => o.value.trim() === String(herhaling.rondes) || o.text.trim().startsWith(String(herhaling.rondes))
    );
    if (optie) zetWaarde(rondes, optie.value);
  } else if (rondes && herhaling.rondes) {
    zetWaarde(rondes, String(herhaling.rondes));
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
          prefillForm(form, prefill);
          if (herhaling) vulHerhaling(form, herhaling);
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
