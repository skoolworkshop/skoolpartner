"use client";

import { useState } from "react";

/**
 * Tabbladen binnen één pagina, in dezelfde stijl als bij een inschrijfdag in
 * het beheer. De inhoud wordt op de server gemaakt en hier alleen getoond of
 * verborgen; wisselen gaat dus meteen, zonder de pagina opnieuw te laden.
 */
export interface Tab {
  sleutel: string;
  label: string;
  teller?: number;
  inhoud: React.ReactNode;
}

export function Tabbladen({ tabs, label }: { tabs: Tab[]; label: string }) {
  const [actief, setActief] = useState(tabs[0]?.sleutel);

  return (
    <div>
      <div role="tablist" aria-label={label} className="mb-4 overflow-x-auto">
        <div className="flex min-w-max gap-1 rounded-pill bg-surface-3 p-1">
          {tabs.map((tab) => {
            const aan = tab.sleutel === actief;
            return (
              <button
                key={tab.sleutel}
                type="button"
                role="tab"
                id={`tab-${tab.sleutel}`}
                aria-selected={aan}
                aria-controls={`paneel-${tab.sleutel}`}
                onClick={() => setActief(tab.sleutel)}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-pill px-4 text-sm font-semibold whitespace-nowrap transition-colors ${
                  aan ? "bg-ink text-white" : "text-muted hover:bg-white hover:text-ink"
                }`}
              >
                {tab.label}
                {tab.teller !== undefined ? (
                  <span
                    className={`rounded-pill px-1.5 text-xs tabular-nums ${aan ? "bg-white/20" : "bg-white text-ink"}`}
                  >
                    {tab.teller}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {tabs.map((tab) => (
        <div
          key={tab.sleutel}
          role="tabpanel"
          id={`paneel-${tab.sleutel}`}
          aria-labelledby={`tab-${tab.sleutel}`}
          hidden={tab.sleutel !== actief}
        >
          {tab.inhoud}
        </div>
      ))}
    </div>
  );
}
