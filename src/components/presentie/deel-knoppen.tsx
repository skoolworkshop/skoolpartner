"use client";

import * as React from "react";
import { Check, Copy, Mail, MessageCircle } from "lucide-react";

/**
 * Een presentielink doorgeven: kopiëren, via WhatsApp of via e-mail. Er
 * wordt niets automatisch verstuurd; de organisator kiest zelf aan wie.
 */
export function DeelKnoppen({ url, onderwerp, tekst }: { url: string; onderwerp: string; tekst: string }) {
  const [gekopieerd, setGekopieerd] = React.useState(false);
  const bericht = `${tekst}\n\n${url}`;

  const kopieer = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Oudere browsers: via een tijdelijk tekstveld.
      const veld = document.createElement("textarea");
      veld.value = url;
      document.body.appendChild(veld);
      veld.select();
      document.execCommand("copy");
      veld.remove();
    }
    setGekopieerd(true);
    window.setTimeout(() => setGekopieerd(false), 2500);
  };

  const knop =
    "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-pill border border-line bg-white px-3.5 text-sm font-semibold font-display transition-colors hover:border-ink";

  return (
    <>
      <button type="button" onClick={kopieer} className={knop} aria-live="polite">
        {gekopieerd ? <Check className="size-4 text-success" aria-hidden /> : <Copy className="size-4 text-accent" aria-hidden />}
        {gekopieerd ? "Gekopieerd" : "Link kopiëren"}
      </button>
      <a
        className={knop}
        href={`https://wa.me/?text=${encodeURIComponent(bericht)}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        <MessageCircle className="size-4 text-accent" aria-hidden />
        WhatsApp
      </a>
      <a className={knop} href={`mailto:?subject=${encodeURIComponent(onderwerp)}&body=${encodeURIComponent(bericht)}`}>
        <Mail className="size-4 text-accent" aria-hidden />
        E-mail
      </a>
    </>
  );
}
