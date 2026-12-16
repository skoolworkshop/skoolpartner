"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/auth/session";
import { confirmParkingRequest, createParkingRequest } from "@/lib/tegoed/mutations";
import { bewaarWebordernummer, mailWeborderGoedkeuren } from "@/lib/tegoed/notify";
import { validateParkingInput, type ParkingInput } from "@/lib/tegoed/regels";

export interface NamensSchoolState {
  status: "idle" | "error";
  message?: string;
  errors?: Partial<Record<keyof ParkingInput, string>>;
}

/**
 * CJP-tegoed bijschrijven namens een school.
 *
 * Dezelfde controles en dezelfde opslag als wanneer de school het zelf doet;
 * alleen staat er bij dat Skool Workshop het heeft ingevoerd, met een
 * eventuele interne notitie. Omdat wij het zelf invoeren, is het geen
 * aanvraag die nog bevestigd moet worden: hij wordt meteen bevestigd en het
 * tegoed staat er direct. Er komen geen SkoolPoints bij.
 * Er gaat geen interne melding uit.
 */
export async function maakAanvraagNamensSchoolAction(
  _prev: NamensSchoolState,
  formData: FormData,
): Promise<NamensSchoolState> {
  const sessie = await requireAdmin();
  const organizationId = String(formData.get("organization_id") ?? "").trim();
  if (!organizationId) return { status: "error", message: "Kies eerst de school of locatie." };

  const input: ParkingInput = {
    schoolName: String(formData.get("school_name") ?? ""),
    cjpSchoolNumber: String(formData.get("cjp_school_number") ?? ""),
    holderName: String(formData.get("holder_name") ?? ""),
    holderEmail: String(formData.get("holder_email") ?? ""),
    holderPhone: String(formData.get("holder_phone") ?? ""),
    amount: String(formData.get("amount") ?? ""),
    purpose: String(formData.get("purpose") ?? ""),
  };

  const controle = validateParkingInput(input);
  if (!controle.ok || !controle.snapshot) {
    return {
      status: "error",
      message: "Er klopt nog iets niet. Kijk de rood gemarkeerde velden na.",
      errors: controle.errors,
    };
  }

  const notitie = String(formData.get("internal_note") ?? "").trim();
  const resultaat = await createParkingRequest({
    organizationId,
    snapshot: controle.snapshot,
    bron: {
      soort: "beheer",
      adminId: sessie.userId,
      adminEmail: sessie.email,
      internalNote: notitie ? notitie.slice(0, 1000) : null,
    },
  });

  if (!resultaat.ok || !resultaat.request) {
    return { status: "error", message: resultaat.message ?? "Het tegoed kon niet worden opgeslagen." };
  }

  // Meteen bevestigen: dat schrijft het tegoed bij, in dezelfde
  // databasefunctie als de knop Bevestigen, dus nooit dubbel.
  const bevestiging = await confirmParkingRequest({
    requestId: resultaat.request.id,
    actorId: sessie.userId,
    actorEmail: sessie.email,
    note: null,
  });

  revalidatePath("/admin/cjp-tegoed");
  revalidatePath(`/admin/organisaties/${organizationId}`);
  revalidatePath("/admin");

  if (!bevestiging.ok) {
    return {
      status: "error",
      message: `Het staat erin, maar bijschrijven lukte niet: ${bevestiging.message} Je vindt het bij Aangevraagd op de CJP-pagina.`,
    };
  }

  await bewaarWebordernummer({
    requestId: resultaat.request.id,
    nummer: String(formData.get("weborder_number") ?? ""),
    actorId: sessie.userId,
    actorEmail: sessie.email,
  });
  let mail = "uit";
  if (formData.get("mail_weborder") === "1") {
    const verstuurd = await mailWeborderGoedkeuren({
      requestId: resultaat.request.id,
      actorId: sessie.userId,
      actorEmail: sessie.email,
    });
    mail = verstuurd.sent ? "verstuurd" : "mislukt";
  }

  redirect(`/admin/cjp-tegoed?bijgeschreven=${resultaat.request.id}&mail=${mail}`);
}
