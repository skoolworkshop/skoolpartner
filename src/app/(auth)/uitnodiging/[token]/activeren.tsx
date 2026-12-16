"use client";

import { useActionState, useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";

import type { UitnodigingState } from "./actions";

/**
 * Activeert het account zodra de pagina open is. De browser verstuurt het
 * formulier zelf; de knop is er voor als dat niet gebeurt. Een virusscanner
 * die de link vooraf opent, verstuurt niets en activeert dus ook niets.
 */
export function Activeren({
  action,
}: {
  action: (state: UitnodigingState, formData: FormData) => Promise<UitnodigingState>;
}) {
  const [state, formAction, bezig] = useActionState(action, { status: "idle" });
  const formulier = useRef<HTMLFormElement>(null);
  const gestart = useRef(false);

  useEffect(() => {
    if (gestart.current) return;
    gestart.current = true;
    formulier.current?.requestSubmit();
  }, []);

  return (
    <form ref={formulier} action={formAction} className="space-y-4">
      {state.status === "error" ? <Alert tone="danger">{state.message}</Alert> : null}
      {bezig ? (
        <p className="text-[15px] text-muted" role="status">
          Je account wordt geactiveerd…
        </p>
      ) : null}
      <Button type="submit" disabled={bezig}>
        {bezig ? "Bezig…" : "Account activeren"}
      </Button>
    </form>
  );
}
