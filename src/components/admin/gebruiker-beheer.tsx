import { ActionForm } from "@/components/admin/action-form";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/form";
import {
  deleteUserAction,
  setUserBlockedAction,
  setUserRoleAction,
  startCustomerPreviewAction,
  updateUserIdentityAction,
} from "@/app/admin/actions";

export interface BeheerProfiel {
  id: string;
  email: string;
  full_name: string | null;
  first_name?: string | null;
  last_name?: string | null;
  is_admin?: boolean | null;
  is_super_admin?: boolean | null;
  is_blocked?: boolean | null;
}

/**
 * Alles wat een beheerder met één account kan: het klantportaal bekijken
 * zoals de klant het ziet, naam en e-mail aanpassen, de rol wijzigen,
 * blokkeren of verwijderen. Staat bij de organisatie van de gebruiker, en
 * voor beheerders zelf bij Instellingen.
 */
export function GebruikerBeheer({
  profiel,
  eigenId,
  kanPortaalOpenen = true,
  organisatie,
}: {
  profiel: BeheerProfiel;
  eigenId: string;
  /** Alleen voor een actief lid van een organisatie. */
  kanPortaalOpenen?: boolean;
  /**
   * De organisatie waarbij deze gebruiker hier staat. Is hij er de enige
   * gebruiker van, dan kan de beheerder bij verwijderen kiezen of de
   * organisatie mee moet. Standaard blijft ze altijd bestaan.
   */
  organisatie?: { id: string; name: string; enigeGebruiker: boolean };
}) {
  const delen = (profiel.full_name ?? "").trim().split(/\s+/).filter(Boolean);
  const voornaam = profiel.first_name ?? delen[0] ?? "";
  const achternaam = profiel.last_name ?? delen.slice(1).join(" ");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {profiel.is_super_admin ? (
          <Badge tone="info">Hoofdbeheerder</Badge>
        ) : profiel.is_admin ? (
          <Badge tone="info">Beheerder</Badge>
        ) : null}
        {profiel.is_blocked ? <Badge tone="danger">Geblokkeerd</Badge> : null}
        {kanPortaalOpenen && !profiel.is_admin && !profiel.is_blocked ? (
          <ActionForm action={startCustomerPreviewAction} submitLabel="Ga naar klantportaal" variant="ink" inline>
            <input type="hidden" name="user_id" value={profiel.id} />
          </ActionForm>
        ) : null}
      </div>

      <details className="group">
        <summary className="cursor-pointer list-none text-sm font-semibold text-ink underline underline-offset-4">
          Account beheren
        </summary>
        <div className="mt-4 space-y-4">
          <ActionForm action={updateUserIdentityAction} submitLabel="Naam en e-mail opslaan" variant="secondary">
            <input type="hidden" name="user_id" value={profiel.id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Voornaam" htmlFor={`voornaam-${profiel.id}`}>
                <Input id={`voornaam-${profiel.id}`} name="first_name" defaultValue={voornaam} required />
              </Field>
              <Field label="Achternaam" htmlFor={`achternaam-${profiel.id}`}>
                <Input id={`achternaam-${profiel.id}`} name="last_name" defaultValue={achternaam} required />
              </Field>
            </div>
            <Field
              label="E-mailadres"
              htmlFor={`email-${profiel.id}`}
              hint={
                profiel.is_super_admin
                  ? "Het inlogadres van de hoofdbeheerder staat op slot; wijzigen kan alleen in Supabase."
                  : undefined
              }
            >
              <Input
                id={`email-${profiel.id}`}
                name="email"
                type="email"
                defaultValue={profiel.email}
                readOnly={Boolean(profiel.is_super_admin)}
                required
              />
            </Field>
          </ActionForm>

          {profiel.id !== eigenId ? (
            <div className="grid gap-4 border-t border-line-soft pt-4 sm:grid-cols-2">
              <ActionForm action={setUserRoleAction} submitLabel="Rol opslaan" variant="secondary">
                <input type="hidden" name="user_id" value={profiel.id} />
                <Field label="Rol" htmlFor={`rol-${profiel.id}`}>
                  <Select id={`rol-${profiel.id}`} name="rol" defaultValue={profiel.is_admin ? "beheerder" : "klant"}>
                    <option value="klant">Klant</option>
                    <option value="beheerder">Beheerder</option>
                  </Select>
                </Field>
              </ActionForm>

              <div className="space-y-3">
                <ActionForm
                  action={setUserBlockedAction}
                  submitLabel={profiel.is_blocked ? "Deblokkeren" : "Blokkeren"}
                  variant="secondary"
                >
                  <input type="hidden" name="user_id" value={profiel.id} />
                  <input type="hidden" name="blocked" value={profiel.is_blocked ? "0" : "1"} />
                </ActionForm>
              </div>
            </div>
          ) : null}

          {profiel.id !== eigenId ? (
            <div className="border-t border-line-soft pt-4">
              <p className="mb-3 text-sm font-semibold text-ink">Account verwijderen</p>
              <ActionForm action={deleteUserAction} submitLabel="Definitief verwijderen" variant="danger">
                <input type="hidden" name="user_id" value={profiel.id} />
                <input type="hidden" name="verwacht" value={profiel.email} />
                {organisatie?.enigeGebruiker ? (
                  <fieldset className="space-y-2">
                    <legend className="mb-1 text-sm font-semibold text-ink">Wat wil je verwijderen?</legend>
                    <input type="hidden" name="organisatie_id" value={organisatie.id} />
                    <label className="flex items-start gap-2 text-sm">
                      <input type="radio" name="keuze" value="alleen_gebruiker" defaultChecked className="mt-1" />
                      <span>
                        <strong>Alleen deze contactpersoon.</strong> {organisatie.name} blijft bestaan, met alle
                        boekingen, facturen, SkoolPoints en CJP-tegoed. Je kunt later iemand anders uitnodigen.
                      </span>
                    </label>
                    <label className="flex items-start gap-2 text-sm">
                      <input type="radio" name="keuze" value="ook_organisatie" className="mt-1" />
                      <span>
                        <strong>Contactpersoon én de organisatie.</strong> {organisatie.name} wordt met alle
                        gegevens en gebruikers definitief verwijderd. Dit kan niet ongedaan worden gemaakt.
                      </span>
                    </label>
                    <Field
                      label="Alleen bij organisatie verwijderen: typ de naam van de organisatie"
                      htmlFor={`bevestig-org-${profiel.id}`}
                      showOptional={false}
                    >
                      <Input
                        id={`bevestig-org-${profiel.id}`}
                        name="organisatie_bevestiging"
                        autoComplete="off"
                        placeholder={organisatie.name}
                      />
                    </Field>
                  </fieldset>
                ) : organisatie ? (
                  <p className="text-sm text-muted">
                    Alleen deze persoon wordt verwijderd. {organisatie.name} en haar gegevens blijven bewaard.
                  </p>
                ) : null}
                <Field label="Bevestig met het e-mailadres" htmlFor={`bevestig-${profiel.id}`} showOptional={false}>
                  <Input id={`bevestig-${profiel.id}`} name="bevestiging" autoComplete="off" placeholder={profiel.email} />
                </Field>
              </ActionForm>
            </div>
          ) : (
            <p className="text-sm text-muted">
              Dit is je eigen beheeraccount, dus rol, blokkering en verwijderen staan op slot.
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
