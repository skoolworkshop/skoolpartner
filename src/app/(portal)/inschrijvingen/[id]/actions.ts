"use server";

import { revalidatePath } from "next/cache";

import { requireMember } from "@/lib/auth/session";
import { trekLinkIn, vernieuwLink } from "@/lib/inschrijving/aanwezigheid";
import { getKlantDag } from "@/lib/inschrijving/klantportaal";

/**
 * Een presentielink vernieuwen of intrekken, door de organisator van de
 * school. Alleen voor een dag van de eigen school; dat wordt hier opnieuw
 * gecontroleerd, niet aangenomen.
 */
export async function presentieLinkAction(dagId: string, formData: FormData): Promise<void> {
  const sessie = await requireMember();
  const gevonden = await getKlantDag(sessie.activeOrganizationId, String(dagId));
  if (!gevonden) return;

  const sleutel = String(formData.get("sleutel") ?? "");
  const wat = String(formData.get("wat") ?? "");
  if (wat === "intrekken") {
    await trekLinkIn({ dagId: gevonden.dag.id, sleutel, doorId: sessie.userId, doorEmail: sessie.email });
  } else if (wat === "vernieuwen") {
    await vernieuwLink({
      dagId: gevonden.dag.id,
      datum: gevonden.dag.datum,
      sleutel,
      doorId: sessie.userId,
      doorEmail: sessie.email,
    });
  }
  revalidatePath(`/inschrijvingen/${gevonden.dag.id}`);
}
