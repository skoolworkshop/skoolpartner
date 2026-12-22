import "server-only";

import { integrationMode, serverEnv } from "@/lib/env";
import { GmailClient } from "@/lib/integrations/gmail/client";
import { huisstijlBericht } from "@/lib/mail/huisstijl";
import { getSettingsWithServiceRole } from "@/lib/settings";
import { resolveSiteUrl } from "@/lib/site-url";

/**
 * Meldt intern bij Skool Workshop dat iemand zijn uitnodiging heeft gebruikt
 * en zijn account heeft geactiveerd.
 *
 * Een bericht van ons aan onszelf: het gaat naar support_email, er gaat niets
 * naar de klant. Het mag het activeren nooit tegenhouden; lukt het niet, dan
 * staat er alleen een regel in de serverlog.
 */
export async function meldActivatieIntern(params: {
  organizationId: string;
  organizationName: string;
  email: string;
  naam: string;
}): Promise<void> {
  try {
    const settings = await getSettingsWithServiceRole();
    const ontvanger = (settings.support_email || "").trim();
    if (!ontvanger) return;

    const wie = params.naam.trim() || params.email;
    const onderwerp = `Account geactiveerd: ${wie} (${params.organizationName})`;

    if (integrationMode("gmail") === "mock") {
      console.info("[uitnodiging] activatiemelding (testmodus) naar", ontvanger, "-", onderwerp);
      return;
    }

    const client = await GmailClient.create();
    if (!client) return;

    const site = (await resolveSiteUrl()).replace(/\/+$/, "");
    await client.sendRaw(
      await huisstijlBericht({
        van: `Team Skool Workshop <${serverEnv.google.mailbox}>`,
        naar: [ontvanger],
        onderwerp,
        aanhefTekst: "Hoi team,",
        tekst: [
          `${wie} heeft het account voor ${params.organizationName} geactiveerd en staat nu als actieve gebruiker in SkoolPartner.`,
          "",
          `E-mailadres: ${params.email}`,
        ].join("\n"),
        knop: site.startsWith("https://")
          ? { tekst: "Bekijk de gebruikers", url: `${site}/admin/organisaties/${params.organizationId}?tab=gebruikers` }
          : null,
        reden: "Interne melding uit SkoolPartner.",
      }),
    );
  } catch (error) {
    // Nooit de foutmelding zelf doorgeven: daar kunnen tokens of adressen in staan.
    console.error("[uitnodiging] activatiemelding kon niet worden verstuurd", error);
  }
}
