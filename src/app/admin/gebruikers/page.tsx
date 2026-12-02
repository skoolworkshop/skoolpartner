import { redirect } from "next/navigation";

/**
 * Gebruikers staan nu bij hun organisatie (Organisatiebeheer > Gebruikers en
 * contact), aanvragen bovenaan Organisatiebeheer en beheerders bij
 * Instellingen. Dit adres blijft werken voor oude links.
 */
export default function AdminUsersPage() {
  redirect("/admin/organisaties");
}
