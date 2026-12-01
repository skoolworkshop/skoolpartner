import { redirect } from "next/navigation";

/** Berichten is vervallen; een oude link naar een gesprek gaat naar het dashboard. */
export default function BerichtVervallen() {
  redirect("/dashboard");
}
