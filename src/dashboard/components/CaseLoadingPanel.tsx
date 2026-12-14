import { FileText, LoaderCircle } from "lucide-react";

export function CaseLoadingPanel({ caseId, title }: { caseId: string; title: string }) {
  return (
    <section className="anv-case-loading" aria-label="Loading selected case">
      <div className="anv-case-loading-message" role="status" aria-live="polite">
        <span className="anv-case-loading-icon" aria-hidden="true"><FileText size={26} /></span>
        <div>
          <p className="anv-case-loading-label"><LoaderCircle size={16} aria-hidden="true" /> Opening case…</p>
          <h3>{title}</h3>
          <p>{caseId} · Loading evidence and saved assessment</p>
        </div>
      </div>
      <div className="anv-case-loading-skeleton" aria-hidden="true">
        <div className="anv-case-loading-summary" />
        <div className="anv-case-loading-line" />
        {[0, 1, 2, 3].map(row => <div className="anv-case-loading-row" key={row}><span /><span /><span /></div>)}
      </div>
    </section>
  );
}
