import "server-only";

import { integrationMode, serverEnv } from "@/lib/env";
import { getSettingsWithServiceRole } from "@/lib/settings";
import { herbeoordeelBronnen, ingestConfirmationEmail } from "@/lib/bookings/ingest";
import { beginSchooljaar } from "@/lib/loyalty/period";
import { laadKandidaten } from "@/lib/organizations/kandidaten";
import { createServiceSupabase } from "@/lib/supabase/server";
import {
  markSyncError,
  markSyncStart,
  markSyncSuccess,
  type SyncResult,
} from "@/lib/integrations/sync-state";
import { betreftMailbox, buildScopedQuery } from "./identity";
import {
  attachmentMeta,
  extractBodies,
  GmailClient,
  hasAttachments,
  headerValue,
  parseAddress,
  parseAddressList,
  type GmailMessage,
} from "./client";
import { MOCK_GMAIL_MESSAGES } from "./mock";

/** Een half jaar voor het begin van het schooljaar. */
function zoekVanaf(): string {
  const [jaar] = beginSchooljaar().split("-").map(Number);
  return `${jaar}-02-01`;
}

/** Zoveel nieuwe berichten halen we per ronde op. De rest volgt de volgende ronde. */
const MAX_NIEUW_PER_RONDE = 150;

export interface NormalizedEmail {
  messageId: string;
  gmailMessageId: string;
  threadId: string;
  from: string | null;
  fromName: string | null;
  to: string[];
  cc: string[];
  subject: string | null;
  sentAt: string;
  snippet: string;
  bodyText: string;
  bodyHtml: string | null;
  labels: string[];
  hasAttachments: boolean;
  attachments: { filename?: string; mimeType: string; size: number }[];
  headers: Record<string, string>;
}

function normalize(message: GmailMessage): NormalizedEmail {
  const from = parseAddress(headerValue(message, "From"));
  const bodies = extractBodies(message);
  const headers: Record<string, string> = {};
  (message.payload?.headers ?? []).forEach((header) => {
    headers[header.name.toLowerCase()] = header.value;
  });

  return {
    messageId: headers["message-id"] ?? message.id,
    gmailMessageId: message.id,
    threadId: message.threadId,
    from: from.email,
    fromName: from.name,
    to: parseAddressList(headerValue(message, "To")),
    cc: parseAddressList(headerValue(message, "Cc")),
    subject: headerValue(message, "Subject"),
    sentAt: message.internalDate
      ? new Date(Number(message.internalDate)).toISOString()
      : new Date().toISOString(),
    snippet: message.snippet ?? "",
    bodyText: bodies.text,
    bodyHtml: bodies.html,
    labels: message.labelIds ?? [],
    hasAttachments: hasAttachments(message),
    attachments: attachmentMeta(message),
    headers,
  };
}

/*
  Er worden geen e-mails meer opgeslagen als bericht: Berichten in het
  klantportaal is vervallen. Gmail wordt alleen nog gelezen om
  boekingsbevestigingen te herkennen en als boeking in het systeem te zetten.
*/

/**
 * Volledige Gmail-synchronisatie. Draait als cron job.
 *
 * Alleen post die aantoonbaar via het boekingenadres loopt én eruitziet als
 * boekingsbevestiging, gaat naar de verwerking. Die controleert de inhoud en
 * maakt alleen bij een duidelijke bevestiging een boeking aan; twijfel komt bij
 * Skool Workshop ter controle.
 */
export async function syncGmail(): Promise<SyncResult> {
  const mode = integrationMode("gmail");
  await markSyncStart("gmail");

  try {
    const settings = await getSettingsWithServiceRole();
    let emails: NormalizedEmail[] = [];

    if (mode === "mock") {
      // Zelfde regel als bij Moneybird: in productie nooit stilletjes
      // verzonnen gegevens in de echte database. Liever een duidelijke fout.
      if (process.env.NODE_ENV === "production") {
        throw new Error(
          "Gmail is niet verbonden: GOOGLE_CLIENT_ID of GOOGLE_CLIENT_SECRET ontbreekt."
        );
      }
      emails = MOCK_GMAIL_MESSAGES.map((message) => ({
        messageId: message.messageId,
        gmailMessageId: message.messageId,
        threadId: message.threadId ?? message.messageId,
        from: message.from,
        fromName: message.fromName ?? null,
        to: message.to,
        cc: message.cc ?? [],
        subject: message.subject,
        sentAt: message.receivedAt ?? new Date().toISOString(),
        snippet: message.bodyText.slice(0, 200),
        bodyText: message.bodyText,
        bodyHtml: null,
        labels: message.labels ?? [],
        hasAttachments: false,
        attachments: [],
        // Ook in testmodus echte headers opbouwen, anders zou de controle op
        // het boekingenadres hieronder alles wegfilteren en zie je in de
        // demo-omgeving een leeg berichtencentrum.
        headers: {
          from: message.from ?? "",
          to: message.to.join(", "),
          cc: (message.cc ?? []).join(", "),
        },
      }));
    } else {
      const client = await GmailClient.create();
      if (!client) {
        throw new Error(
          "Gmail is nog niet geautoriseerd. Doorloop eerst Admin > Integraties > Gmail koppelen."
        );
      }
      // Alle bevestigingen van dit schooljaar via het boekingenadres. Wat niet
      // bij boekingen hoort, verlaat Google dus niet eens. Wat we al kennen
      // halen we niet opnieuw op; nieuwe berichten gaan in porties, zodat een
      // eerste keer met een volle mailbox gewoon over meerdere rondes loopt.
      // Een bevestiging gaat vaak maanden voor de workshop de deur uit. Dus
      // zoeken we vanaf een half jaar voor het schooljaar; welke workshops
      // echt bij dit schooljaar horen, beslist de workshopdatum.
      const vanaf = zoekVanaf().replaceAll("-", "/");
      const query = buildScopedQuery(
        serverEnv.google.mailbox,
        `subject:bevestiging after:${vanaf} -in:spam -in:trash -in:drafts`
      );
      const ids: string[] = [];
      let pageToken: string | undefined;
      for (let pagina = 0; pagina < 10; pagina += 1) {
        const list = await client.listMessages(query, pageToken, 500);
        ids.push(...(list.messages ?? []).map((m) => m.id));
        pageToken = list.nextPageToken;
        if (!pageToken) break;
      }

      const bekend = new Set<string>();
      const supabase = createServiceSupabase();
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await supabase
          .from("booking_sources")
          .select("external_message_id")
          .eq("channel", "gmail")
          .in("external_message_id", ids.slice(i, i + 200));
        for (const rij of data ?? []) bekend.add(rij.external_message_id);
      }

      for (const id of ids.filter((id) => !bekend.has(id)).slice(0, MAX_NIEUW_PER_RONDE)) {
        const message = await client.getMessage(id);
        emails.push(normalize(message));
      }
    }

    const mailbox = serverEnv.google.mailbox;
    const kandidaten = await laadKandidaten();
    let bookingCount = 0;
    let reviewCount = 0;
    let mislukt = 0;
    let laatsteFout: string | null = null;

    for (const email of emails) {
      // Hoort dit bericht bij het boekingenadres? De gekoppelde mailbox is
      // persoonlijk; wat niet via boekingen@ loopt, laten we liggen.
      if (!betreftMailbox(email.headers, mailbox)) continue;

      // Alleen boekingsbevestigingen.
      const looksRelevant =
        email.labels.some(
          (label) => label.toLowerCase() === settings.booking_confirmation_label.toLowerCase()
        ) || /bevestiging/i.test(email.subject ?? "");

      if (looksRelevant) {
        // Eén lastig bericht mag de rest niet tegenhouden.
        const outcome = await ingestConfirmationEmail({
          messageId: email.gmailMessageId,
          threadId: email.threadId,
          from: email.from,
          fromName: email.fromName,
          to: email.to,
          cc: email.cc,
          subject: email.subject,
          bodyText: email.bodyText,
          labels: email.labels,
          receivedAt: email.sentAt,
          headers: email.headers,
        }, kandidaten).catch((error: unknown) => {
          mislukt += 1;
          laatsteFout = error instanceof Error ? error.message.slice(0, 200) : "onbekend";
          return null;
        });
        if (outcome?.status === "created") bookingCount += 1;
        if (outcome?.status === "needs_review") reviewCount += 1;
      }
    }

    // Bevestigingen die eerder nog geen boeking werden, opnieuw bekijken: de
    // school kan zich inmiddels hebben aangemeld.
    const opnieuw = await herbeoordeelBronnen(`${zoekVanaf()}T00:00:00Z`, kandidaten);
    bookingCount += opnieuw.aangemaakt;

    await markSyncSuccess("gmail", {
      itemsProcessed: emails.length,
      metadata: {
        mode,
        bookings: bookingCount,
        review: reviewCount,
        opnieuw_bekeken: opnieuw.bekeken,
        niet_verwerkt: mislukt,
        laatste_fout: laatsteFout,
      },
    });

    return {
      integration: "gmail",
      ok: true,
      mode,
      itemsProcessed: emails.length,
      details: { bookings: bookingCount, review: reviewCount },
    };
  } catch (error) {
    await markSyncError("gmail", error);
    return {
      integration: "gmail",
      ok: false,
      mode,
      itemsProcessed: 0,
      message: error instanceof Error ? error.message : "Onbekende fout",
    };
  }
}
