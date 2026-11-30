"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { publicEnv } from "@/lib/env";
import { RESULTS_BUCKET } from "@/lib/results/constants";
import { signedUploadUrl, uploadMetVoortgang } from "@/lib/results/upload-voortgang";
import { confirmUpload, requestUploadTarget } from "./upload-actions";

type Regel = {
  id: number;
  naam: string;
  grootte: number;
  status: "wachten" | "bezig" | "klaar" | "fout";
  verstuurd: number;
  /** Bytes per seconde sinds het begin van deze upload. */
  snelheid?: number;
  melding?: string;
};

function mb(bytes: number): string {
  return (bytes / 1024 / 1024).toFixed(1).replace(".", ",");
}

/**
 * Uploadt bestanden rechtstreeks naar Supabase Storage, twee tegelijk, met een
 * tijdelijke link die de server per bestand aanmaakt. Per bestand staat er hoe
 * ver hij is en hoe snel het gaat, zodat een grote video niet lijkt vast te
 * zitten. Gaat er bij één bestand iets mis, dan lopen de andere gewoon door.
 */
export function ResultUploader({
  resultId,
  maxMb,
}: {
  resultId: string;
  maxMb: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [regels, setRegels] = useState<Regel[]>([]);
  const [bezig, setBezig] = useState(false);
  const [, startTransition] = useTransition();

  function werkBij(id: number, wijziging: Partial<Regel>) {
    setRegels((vorige) => vorige.map((regel) => (regel.id === id ? { ...regel, ...wijziging } : regel)));
  }

  async function uploadEen(file: File, id: number): Promise<void> {
    werkBij(id, { status: "bezig", verstuurd: 0 });
    const begonnenOp = Date.now();

    const doel = await requestUploadTarget(resultId, file.name, file.size);
    if ("error" in doel) {
      werkBij(id, { status: "fout", melding: doel.error });
      return;
    }

    const uitkomst = await uploadMetVoortgang({
      url: signedUploadUrl({
        supabaseUrl: publicEnv.supabaseUrl,
        bucket: RESULTS_BUCKET,
        pad: doel.path,
        token: doel.token,
      }),
      anonKey: publicEnv.supabaseAnonKey,
      bestand: file,
      opVoortgang: ({ verstuurd }) =>
        werkBij(id, { verstuurd, snelheid: verstuurd / Math.max((Date.now() - begonnenOp) / 1000, 0.5) }),
    });
    if (!uitkomst.ok) {
      werkBij(id, { status: "fout", melding: uitkomst.fout });
      return;
    }

    const bevestigd = await confirmUpload({
      resultId,
      path: doel.path,
      fileName: file.name,
      mimeType: file.type || null,
      sizeBytes: file.size,
    });

    if (!bevestigd.ok) {
      werkBij(id, { status: "fout", melding: bevestigd.error });
      return;
    }
    werkBij(id, { status: "klaar", verstuurd: file.size });
  }

  async function onChange(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    if (files.length === 0) return;

    setBezig(true);
    setRegels(files.map((f, id) => ({ id, naam: f.name, grootte: f.size, status: "wachten" as const, verstuurd: 0 })));

    // Twee tegelijk: meer helpt niet, want ze delen dezelfde internetverbinding,
    // en zo is het eerste bestand eerder klaar.
    let volgende = 0;
    async function werker() {
      while (volgende < files.length) {
        const id = volgende;
        volgende += 1;
        await uploadEen(files[id], id);
      }
    }
    await Promise.all([werker(), werker()]);

    setBezig(false);
    if (input.current) input.current.value = "";
    startTransition(() => router.refresh());
  }

  return (
    <div className="space-y-3">
      <input
        ref={input}
        id={`upload-${resultId}`}
        type="file"
        multiple
        className="sr-only"
        onChange={onChange}
        disabled={bezig}
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={bezig}
        onClick={() => input.current?.click()}
      >
        <Upload aria-hidden className="size-4" />
        {bezig ? "Bezig met uploaden…" : "Bestanden kiezen"}
      </Button>

      <p className="text-sm text-muted">
        Maximaal {maxMb} MB per bestand. Is een video groter, voeg dan hieronder een
        WeTransfer-link toe.
      </p>

      {regels.length > 0 ? (
        <div aria-live="polite">
          <p className="mb-2 text-sm font-medium">
            {regels.filter((regel) => regel.status === "klaar").length} van {regels.length} bestanden klaar
          </p>
        <ul className="space-y-1 text-sm">
          {regels.map((regel) => (
            <li key={regel.id} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{regel.naam}</span>
              <span className="text-muted">{mb(regel.grootte)} MB</span>
              {regel.status === "wachten" ? <span className="text-muted">wacht…</span> : null}
              {regel.status === "bezig" ? (
                <span className="text-muted tabular-nums">
                  {Math.floor((regel.verstuurd / Math.max(regel.grootte, 1)) * 100)}%
                  {regel.snelheid ? ` · ${mb(regel.snelheid)} MB per seconde` : ""}
                </span>
              ) : null}
              {regel.status === "klaar" ? <span className="text-muted">geüpload</span> : null}
              {regel.status === "fout" ? (
                <Alert tone="danger" className="w-full">
                  {regel.melding ?? "Uploaden is niet gelukt."}
                </Alert>
              ) : null}
            </li>
          ))}
        </ul>
        </div>
      ) : null}
    </div>
  );
}
