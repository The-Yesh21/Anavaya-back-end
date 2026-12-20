import { useEffect, useState } from "react";
import { LoaderCircle, Trash2 } from "lucide-react";

export interface PendingDeletion {
  kind: "case" | "document";
  caseId: string;
  label: string;
  stage: "deleting" | "refreshing";
}

export function DeletionProgress({ operation }: { operation: PendingDeletion }) {
  const [takingLonger, setTakingLonger] = useState(false);
  useEffect(() => {
    setTakingLonger(false);
    const timer = window.setTimeout(() => setTakingLonger(true), 12000);
    return () => window.clearTimeout(timer);
  }, [operation.stage]);

  return (
    <div className="anv-deletion-overlay">
      <section className="anv-deletion-card" role="status" aria-live="polite" aria-atomic="true" aria-label="Deletion progress">
        <Trash2 size={26} aria-hidden="true" />
        <h2>{operation.stage === "refreshing" ? "Updating the case docket…" : operation.kind === "case" ? "Deleting case…" : "Removing document…"}</h2>
        <p className="anv-deletion-target">{operation.label}</p>
        <p>{operation.caseId}</p>
        <p>{operation.stage === "refreshing"
          ? "Deletion confirmed. Refreshing the remaining cases and evidence."
          : "Please wait while the server removes the selected item. Avoid submitting the deletion again."}</p>
        <LoaderCircle className="anv-case-loading-spin" size={24} aria-hidden="true" />
        {takingLonger ? <p>This is taking longer than usual. Still waiting for the server to finish.</p> : null}
      </section>
    </div>
  );
}
