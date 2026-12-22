import "server-only";

import { controleerBeheeractie } from "@/lib/admin/hoofdbeheer-server";
import { recordAudit } from "@/lib/audit";
import { verwijderLogoBestanden } from "@/lib/organizations/logo";
import { RESULTS_BUCKET } from "@/lib/results/constants";
import { exactEmailPatroon } from "@/lib/organizations/uitnodiging-gegevens";
import { createServiceSupabase } from "@/lib/supabase/server";

/**
 * Definitief verwijderen van een gebruiker of een organisatie.
 *
 * Dit is onomkeerbaar en bedoeld voor het recht op vergetelheid uit de AVG.
 * Uitgangspunten:
 *
 *  * Alleen een ingelogde beheerder bereikt de server action. De eigen
 *    beheeraccount kan nooit via deze route worden verwijderd.
 *  * Voordat er iets weggaat, gaat er een regel in het auditlogboek. Dat is de
 *    enige plek waar achteraf nog staat dát er iets is verwijderd, en door wie.
 *    Er blijft daarbij bewust geen persoonsgegeven over, alleen het adres, want
 *    zonder dat is de logregel waardeloos bij een controle.
 *  * Bestanden in de opslag worden echt verwijderd, niet alleen de verwijzing.
 */

export interface DeleteResult {
  ok: boolean;
  message: string;
  /** Gebruikers die ook bij een andere school horen en hun account hielden. */
  behouden?: number;
}

/* -------------------------------------------------------------------------- */
/* Gebruiker                                                                   */
/* -------------------------------------------------------------------------- */

export async function deleteUserPermanently(params: {
  userId: string;
  actorId: string;
  actorEmail: string;
  /**
   * Organisaties die bewust mee weg moeten, door de beheerder bevestigd.
   * Standaard leeg: dan verdwijnt alleen de persoon en blijft elke
   * organisatie met al haar gegevens bestaan. Een organisatie met nog een
   * andere gebruiker wordt nooit meegenomen.
   */
  ookOrganisaties?: string[];
}): Promise<DeleteResult> {
  const supabase = createServiceSupabase();

  if (params.userId === params.actorId) {
    return { ok: false, message: "Je kunt je eigen account niet verwijderen." };
  }

  // Ook hier, zodat geen enkele route om de bescherming heen kan.
  const controle = await controleerBeheeractie("verwijderen", params.actorId, params.userId);
  if (!controle.ok) return { ok: false, message: controle.message };

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, full_name")
    .eq("id", params.userId)
    .maybeSingle();

  if (!profile) {
    return { ok: false, message: "Deze gebruiker bestaat niet (meer)." };
  }

  // Alleen organisaties die de beheerder uitdrukkelijk koos, en alleen als
  // deze persoon er de enige actieve of wachtende gebruiker is. Anders blijft
  // de organisatie met al haar boekingen, facturen, punten en tegoed staan.
  const organizationsToDelete: string[] = [];
  const gevraagd = [...new Set(params.ookOrganisaties ?? [])];
  for (const organizationId of gevraagd) {
    const { data: lid } = await supabase
      .from("organization_members")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("user_id", profile.id)
      .maybeSingle();
    if (!lid) {
      return { ok: false, message: "Deze gebruiker hoort niet bij de gekozen organisatie. Er is niets verwijderd." };
    }
    const { count } = await supabase
      .from("organization_members")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .neq("user_id", profile.id)
      .in("status", ["active", "pending"]);
    if ((count ?? 0) > 0) {
      return {
        ok: false,
        message: "Deze organisatie heeft nog andere gebruikers en wordt daarom niet verwijderd. Er is niets verwijderd.",
      };
    }
    organizationsToDelete.push(organizationId);
  }

  // Alleen dát er iets is verwijderd, en door wie. Geen naam of e-mailadres:
  // alles van deze persoon verdwijnt, ook uit het logboek.
  await recordAudit({
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: "user.deleted_permanently",
    entityType: "profiles",
    entityId: profile.id,
    before: { organisaties_mee_verwijderd: organizationsToDelete.length },
    reason: "Definitief verwijderd door een beheerder",
  });

  for (const organizationId of organizationsToDelete) {
    const organizationResult = await deleteOrganizationPermanently({
      organizationId,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
    });
    if (!organizationResult.ok) {
      return {
        ok: false,
        message: `De gebruiker is nog niet verwijderd, omdat de gekoppelde organisatie niet volledig kon worden verwijderd: ${organizationResult.message}`,
      };
    }
  }

  // Met de organisatie kan het account al zijn meegegaan.
  const { data: nogEr } = await supabase.from("profiles").select("id").eq("id", profile.id).maybeSingle();

  // Het profiel hangt met on delete cascade aan auth.users, en lidmaatschappen
  // hangen weer aan het profiel. Eén verwijdering ruimt dus de hele keten op.
  // Boekingen, facturen en punten van een organisatie die blijft, blijven
  // staan: die horen bij de school. De verwijzing naar de persoon wordt
  // leeggemaakt. Zijn geschiedenis in het logboek gaat wel weg.
  if (nogEr) {
    const fout = await verwijderAccount(profile.id, profile.email);
    if (fout) return { ok: false, message: `Verwijderen is niet gelukt: ${fout}` };
  }

  return {
    ok: true,
    message: organizationsToDelete.length > 0
      ? `${profile.email} en de organisatie zijn definitief verwijderd.`
      : `${profile.email} is definitief verwijderd. De organisatie en al haar gegevens blijven bewaard.`,
  };
}

/* -------------------------------------------------------------------------- */
/* Organisatie                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Verwijdert een organisatie met alles wat eraan hangt: boekingen, facturen,
 * SkoolPoints, CJP-tegoed, berichten, resultaten, inschrijfdagen, haar
 * gebruikers en haar geschiedenis in het logboek. Een gebruiker die ook bij
 * een andere school hoort, houdt zijn account; beheerders blijven altijd.
 */
export async function deleteOrganizationPermanently(params: {
  organizationId: string;
  actorId: string;
  actorEmail: string;
}): Promise<DeleteResult> {
  const supabase = createServiceSupabase();
  const orgId = params.organizationId;

  const { data: organization } = await supabase
    .from("organizations")
    .select("id, name, slug")
    .eq("id", orgId)
    .maybeSingle();

  if (!organization) {
    return { ok: false, message: "Deze organisatie bestaat niet (meer)." };
  }

  // Tellingen vooraf, zodat het auditlogboek laat zien hoeveel er weg is.
  const [{ count: bookings }, { count: invoices }, { count: members }] = await Promise.all([
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq("organization_id", orgId),
    supabase.from("invoices").select("id", { count: "exact", head: true }).eq("organization_id", orgId),
    supabase
      .from("organization_members")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId),
  ]);

  // De gebruikers van deze organisatie gaan mee. Behalve beheerders van
  // Skool Workshop, en wie nog bij een andere organisatie hoort: die houdt
  // zijn account voor die andere school.
  const { data: ledenRijen } = await supabase
    .from("organization_members")
    .select("user_id, profiles!organization_members_user_id_fkey(id, email, is_admin)")
    .eq("organization_id", orgId);
  const teVerwijderen: { id: string; email: string }[] = [];
  let behouden = 0;
  for (const rij of (ledenRijen ?? []) as unknown as {
    user_id: string;
    profiles: { id: string; email: string; is_admin: boolean | null } | null;
  }[]) {
    if (!rij.profiles || rij.profiles.is_admin || rij.user_id === params.actorId) continue;
    const { count: elders } = await supabase
      .from("organization_members")
      .select("id", { count: "exact", head: true })
      .eq("user_id", rij.user_id)
      .neq("organization_id", orgId)
      .in("status", ["active", "pending"]);
    if ((elders ?? 0) > 0) {
      behouden += 1;
      continue;
    }
    if (!teVerwijderen.some((p) => p.id === rij.profiles!.id)) {
      teVerwijderen.push({ id: rij.profiles.id, email: rij.profiles.email });
    }
  }

  // Alleen dát er iets is verwijderd, en door wie, met aantallen. Geen naam:
  // alles van deze organisatie verdwijnt, ook uit het logboek.
  await recordAudit({
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: "organization.deleted_permanently",
    entityType: "organizations",
    entityId: orgId,
    before: {
      boekingen: bookings ?? 0,
      facturen: invoices ?? 0,
      leden: members ?? 0,
      gebruikers_verwijderd: teVerwijderen.length,
    },
    reason: "Definitief verwijderd door een beheerder",
  });

  /* --- Bestanden uit de opslag halen ------------------------------------- */
  const { data: results } = await supabase
    .from("workshop_results")
    .select("id")
    .eq("organization_id", orgId);

  const resultIds = (results ?? []).map((r) => r.id);

  if (resultIds.length > 0) {
    const { data: files } = await supabase
      .from("workshop_result_files")
      .select("storage_path")
      .in("result_id", resultIds);

    const paths = (files ?? [])
      .map((f) => f.storage_path)
      .filter((p): p is string => Boolean(p));

    if (paths.length > 0) {
      await supabase.storage.from(RESULTS_BUCKET).remove(paths);
    }

    await supabase.from("workshop_result_files").delete().in("result_id", resultIds);
    await supabase.from("workshop_results").delete().eq("organization_id", orgId);
  }

  /* --- Logo ---------------------------------------------------------------- */
  await verwijderLogoBestanden(orgId);

  /* --- Berichten ---------------------------------------------------------- */
  const { data: threads } = await supabase
    .from("message_threads")
    .select("id")
    .eq("organization_id", orgId);

  const threadIds = (threads ?? []).map((t) => t.id);
  if (threadIds.length > 0) {
    await supabase.from("messages").delete().in("thread_id", threadIds);
  }
  await supabase.from("message_threads").delete().eq("organization_id", orgId);
  await supabase.from("outbound_messages").delete().eq("organization_id", orgId);

  /* --- SkoolPoints -------------------------------------------------------- */
  const { data: transactions } = await supabase
    .from("loyalty_transactions")
    .select("id")
    .eq("organization_id", orgId);

  const transactionIds = (transactions ?? []).map((t) => t.id);
  if (transactionIds.length > 0) {
    await supabase.from("loyalty_transaction_events").delete().in("transaction_id", transactionIds);
  }
  await supabase.from("redemption_requests").delete().eq("organization_id", orgId);
  await supabase.from("loyalty_transactions").delete().eq("organization_id", orgId);
  await supabase.from("loyalty_accounts").delete().eq("organization_id", orgId);

  /* --- Boekingen en facturen ---------------------------------------------- */
  const { data: bookingRows } = await supabase
    .from("bookings")
    .select("id")
    .eq("organization_id", orgId);
  const bookingIds = (bookingRows ?? []).map((b) => b.id);

  const { data: invoiceRows } = await supabase
    .from("invoices")
    .select("id")
    .eq("organization_id", orgId);
  const invoiceIds = (invoiceRows ?? []).map((i) => i.id);

  if (bookingIds.length > 0) {
    await supabase.from("booking_invoices").delete().in("booking_id", bookingIds);
    await supabase.from("booking_sources").delete().in("booking_id", bookingIds);
  }
  if (invoiceIds.length > 0) {
    await supabase.from("invoice_lines").delete().in("invoice_id", invoiceIds);
  }

  await supabase.from("invoices").delete().eq("organization_id", orgId);
  await supabase.from("reviews").delete().eq("organization_id", orgId);
  await supabase.from("bookings").delete().eq("organization_id", orgId);

  /* --- Inschrijfdagen ------------------------------------------------------ */
  // Een inschrijfdag houdt zijn organisatie bewust vast (on delete restrict):
  // zonder deze stap liep het verwijderen hier vast en bleef de organisatie
  // half verwijderd achter. Met de dag verdwijnen ook de klassen, rondes,
  // workshops, leerlingen, keuzes, toegangen en verificatiecodes; die hangen
  // er met on delete cascade aan.
  const { error: dagFout } = await supabase.from("enrollment_events").delete().eq("organization_id", orgId);
  if (dagFout) {
    return {
      ok: false,
      message: `Er is een deel verwijderd, maar de inschrijfdagen niet: ${dagFout.message}`,
    };
  }

  /* --- Organisatie zelf ---------------------------------------------------- */
  await supabase.from("organization_contacts").delete().eq("organization_id", orgId);
  await supabase.from("organization_invites").delete().eq("organization_id", orgId);
  await supabase.from("organization_members").delete().eq("organization_id", orgId);
  await supabase.from("organization_domains").delete().eq("organization_id", orgId);
  await supabase
    .from("external_record_mappings")
    .delete()
    .eq("internal_table", "organizations")
    .eq("internal_id", orgId);

  // De geschiedenis van deze organisatie in het logboek. De anonieme regel
  // van zojuist heeft geen organization_id en blijft dus staan.
  await supabase.from("audit_logs").delete().eq("organization_id", orgId);
  await supabase
    .from("audit_logs")
    .delete()
    .eq("entity_id", orgId)
    .neq("action", "organization.deleted_permanently");

  const { error } = await supabase.from("organizations").delete().eq("id", orgId);

  if (error) {
    return {
      ok: false,
      message: `Er is een deel verwijderd, maar de organisatie zelf niet: ${error.message}`,
    };
  }

  // Nu de gebruikers, met hun eigen geschiedenis.
  const mislukt: string[] = [];
  for (const persoon of teVerwijderen) {
    const fout = await verwijderAccount(persoon.id, persoon.email);
    if (fout) mislukt.push(persoon.email);
  }
  if (mislukt.length > 0) {
    return {
      ok: false,
      message: `De organisatie is verwijderd, maar deze accounts niet: ${mislukt.join(", ")}. Verwijder ze bij Organisaties onder Accounts zonder organisatie.`,
    };
  }

  const gebruikers =
    teVerwijderen.length === 1 ? "1 gebruiker" : `${teVerwijderen.length} gebruikers`;
  return {
    ok: true,
    behouden,
    message: `${organization.name} is definitief verwijderd, met ${gebruikers}, ${bookings ?? 0} boekingen en ${invoices ?? 0} facturen.${
      behouden > 0 ? ` ${behouden} gebruiker(s) hoorden ook bij een andere school en hebben hun account gehouden.` : ""
    }`,
  };
}

/* -------------------------------------------------------------------------- */
/* Hulpjes: account en geschiedenis                                             */
/* -------------------------------------------------------------------------- */

/**
 * Haalt de geschiedenis van een persoon uit het auditlogboek: wat hij zelf
 * deed en wat er over hem is vastgelegd. Alleen de anonieme regel dat er
 * iets is verwijderd, blijft staan.
 */
async function wisGeschiedenisVanPersoon(userId: string, email: string): Promise<void> {
  const supabase = createServiceSupabase();
  const adres = exactEmailPatroon(email.toLowerCase());
  await supabase.from("audit_logs").delete().eq("actor_id", userId);
  await supabase.from("audit_logs").delete().eq("entity_id", userId).neq("action", "user.deleted_permanently");
  if (adres) {
    await supabase.from("audit_logs").delete().ilike("actor_email", adres);
    await supabase.from("audit_logs").delete().ilike("entity_id", adres);
    await supabase.from("organization_contacts").delete().ilike("email", adres);
    await supabase.from("organization_invites").delete().ilike("email", adres);
  }
}

/** Verwijdert één account met zijn geschiedenis. Geeft een foutmelding terug als het niet lukt. */
async function verwijderAccount(userId: string, email: string): Promise<string | null> {
  const supabase = createServiceSupabase();
  await wisGeschiedenisVanPersoon(userId, email);
  const { error } = await supabase.auth.admin.deleteUser(userId);
  return error ? error.message : null;
}
