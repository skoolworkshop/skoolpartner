/**
 * Het vinkje bij goedkeuren en bijschrijven van CJP-tegoed: mail de
 * budgethouder dat de CJP-weborder klaarstaat. Standaard aan; uitvinken als
 * de weborder nog niet in CJP is aangemaakt.
 */
export function WeborderMailVinkje({ id }: { id: string }) {
  return (
    <label htmlFor={id} className="flex max-w-xl items-start gap-2 text-sm">
      <input id={id} type="checkbox" name="mail_weborder" value="1" defaultChecked className="mt-1" />
      <span>
        <strong>Mail de budgethouder dat de CJP-weborder klaarstaat om goed te keuren.</strong> De contactpersonen
        van de school krijgen een kopie. Vink uit als de weborder nog niet in CJP is aangemaakt.
      </span>
    </label>
  );
}
