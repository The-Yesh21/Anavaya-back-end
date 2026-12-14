import { Selector } from "@astryxdesign/core/Selector";
import { FileText, FolderKanban, Gavel, GitBranch, Scale } from "lucide-react";

const modules = [
  { value: "case-tab", label: "Case & Evidence", description: "Documents and case workspace", icon: FolderKanban },
  { value: "details-tab", label: "Analysis", description: "Assessment and evidence insights", icon: FileText },
  { value: "bail-tab", label: "Bail Intelligence", description: "Bail factors and saved report", icon: Scale },
  { value: "tree-tab", label: "Decision Tree", description: "Explore the deterministic decision path", icon: GitBranch },
  { value: "courtroom-tab", label: "Courtroom", description: "Local courtroom workspace", icon: Gavel },
];

export function CaseModuleSelector({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="anv-module-picker">
      <Selector
        label="Case module"
        isLabelHidden
        width="100%"
        size="md"
        value={value}
        onChange={(next) => { if (next) onChange(next); }}
        options={modules}
        placement="below"
        presentation="popover"
        renderValue={(option) => {
          const ModuleIcon = modules.find((item) => item.value === option.value)?.icon || FolderKanban;
          return <span className="anv-module-value"><ModuleIcon size={18} aria-hidden="true" /><span>{option.label}</span></span>;
        }}
        renderOption={(option) => {
          const ModuleIcon = modules.find((item) => item.value === option.value)?.icon || FolderKanban;
          return <span className="anv-module-option"><span className="anv-module-option-icon"><ModuleIcon size={19} aria-hidden="true" /></span><span className="anv-module-option-copy"><strong>{option.label}</strong><span>{option.description}</span></span></span>;
        }}
      />
    </div>
  );
}
