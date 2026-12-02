import { ActionForm } from "@/components/admin/action-form";
import { Badge } from "@/components/ui/badge";
import { Field, Input } from "@/components/ui/form";
import { formatShortDate } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import type { RegistrationDetails } from "@/lib/types/database";
import { approveMembershipAction, rejectMembershipAction } from "@/app/admin/actions";

export interface AanvraagRij {
  id: string;
  created_at: string;
  source: string;
  requested_details: RegistrationDetails | null;
  profiles: { email: string; full_name: string | null } | null;
  organizations?: { name: string } | null;
}

/**
 * Een gebruiker die toegang vraagt tot een organisatie. Pas na goedkeuren
 * ziet hij de gegevens van die school.
 */
export function AanvraagGoedkeuren({ row }: { row: AanvraagRij }) {
  return (
    <li className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <p className="font-semibold">
            {row.profiles?.full_name ?? row.profiles?.email ?? "Onbekend"}
          </p>
          <p className="text-sm text-muted">
            {row.profiles?.email}
            {row.organizations?.name ? (
              <>
                {" "}· wil bij <strong className="text-ink">{row.organizations.name}</strong>
              </>
            ) : (
              " · wacht op goedkeuring"
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={row.source === "domain_match" ? "info" : "neutral"}>
            {row.source === "domain_match"
              ? "Domeinsuggestie"
              : row.source === "invite"
                ? "Uitnodiging"
                : "Zelf aangevraagd"}
          </Badge>
          <span className="text-sm text-muted">{formatShortDate(row.created_at)}</span>
        </div>
      </div>

      {row.requested_details ? (
        <div className="rounded-card border border-line-soft bg-surface-1 px-4 py-3 text-sm">
          <p className="mb-1 font-semibold">Ingevuld bij registratie</p>
          <p className="text-muted">
            {[
              row.requested_details.job_title,
              row.requested_details.phone
                ? formatPhone(row.requested_details.phone)
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className="text-muted">
            {[
              [
                row.requested_details.street,
                row.requested_details.house_number,
                row.requested_details.house_number_addition,
              ]
                .filter(Boolean)
                .join(" "),
              [row.requested_details.postal_code, row.requested_details.city]
                .filter(Boolean)
                .join(" "),
            ]
              .filter(Boolean)
              .join(", ")}
          </p>
          <p className="mt-1.5 text-muted">
            Deze gegevens vullen bij goedkeuren alleen lege velden van de organisatie
            aan. Wat er al stond, blijft staan.
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-4">
        <ActionForm action={approveMembershipAction} submitLabel="Goedkeuren" inline>
          <input type="hidden" name="member_id" value={row.id} />
        </ActionForm>

        <ActionForm
          action={rejectMembershipAction}
          submitLabel="Afwijzen"
          variant="secondary"
          inline
        >
          <input type="hidden" name="member_id" value={row.id} />
          <Field label="Reden" htmlFor={`reject-${row.id}`} className="min-w-56">
            <Input id={`reject-${row.id}`} name="reason" placeholder="Optioneel" />
          </Field>
        </ActionForm>
      </div>
    </li>
  );
}
