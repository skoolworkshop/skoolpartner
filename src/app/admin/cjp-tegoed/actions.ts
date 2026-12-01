"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/auth/session";
import { getSettingsWithServiceRole } from "@/lib/settings";
import { createParkingRequest } from "@/lib/tegoed/mutations";
import { validateParkingInput, type ParkingInput } from "@/lib/tegoed/regels";

export interface NamensSchoolState {
  status: "idle" | "error";
  message?: string;
  errors?: Partial<Record<keyof ParkingInput, string>>;
}

/**
 * Een CJP-aanvraag invoeren namens een school.
 *
 * Dezelfde controles en dezelfde opslag als wanneer de school het zelf doet;
 * alleen staat er bij dat Skool Workshop hem heeft aangemaakt, met een
 * eventuele interne notitie. De aanvraag begint op Aangevraagd en wordt
 * daarna op de gewone manier bevestigd. Er gaat geen interne melding uit,
 * want Skool Workshop heeft hem zelf ingevoerd.
 */
export async function maakAanvraagNamensSchoolAction(
  _prev: NamensSchoolState,
  formData: FormData,
): Promise<NamensSchoolState> {
  const sessie = await requireAdmin();
  const settings = await getSettingsWithServiceRole();

  const organizationId = String(formData.get("organization_id") ?? "").trim();
  if (!organizationId) return { status: "error", message: "Kies eerst de school of locatie." };

  const input: ParkingInput = {
    schoolName: String(formData.get("school_name") ?? ""),
    cjpSchoolNumber: String(formData.get("cjp_school_number") ?? ""),
    holderName: String(formData.get("holder_name") ?? ""),
    holderEmail: String(formData.get("holder_email") ?? ""),
    holderPhone: String(formData.get("holder_phone") ?? ""),
    amount: String(formData.get("amount") ?? ""),
  };

  const controle = validateParkingInput(input, { minimumCents: settings.cjp_minimum_amount_cents });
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
    return { status: "error", message: resultaat.message ?? "De aanvraag kon niet worden opgeslagen." };
  }

  revalidatePath("/admin/cjp-tegoed");
  revalidatePath("/admin");
  redirect(`/admin/cjp-tegoed?aangemaakt=${resultaat.request.id}`);
}
