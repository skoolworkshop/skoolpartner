"use client";

import { useEffect } from "react";

/**
 * Klapt een ingeklapt blok open als de link ernaar wijst.
 *
 * Een klik op #workshop-123 springt naar dat blok, maar een dichte <details>
 * gaat daar niet vanzelf van open. Dit doet dat wel, ook bij het laden van
 * de pagina met zo'n adres.
 */
export function OpenBijAnker() {
  useEffect(() => {
    function open() {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const blok = document.getElementById(id);
      if (blok instanceof HTMLDetailsElement) {
        blok.open = true;
        blok.scrollIntoView({ block: "start" });
      }
    }
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  return null;
}
