import { redirect } from "next/navigation";

/**
 * Berichten in het klantportaal is vervallen. De e-mails met Skool Workshop
 * staan al in de eigen inbox van de school; SkoolPartner slaat ze niet meer
 * op. Een oude link of bladwijzer komt gewoon op het dashboard uit.
 */
export default function BerichtenVervallen() {
  redirect("/dashboard");
}
