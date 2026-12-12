import { ChevronDown, Info, Send } from "lucide-react";
import {
  FIELD_ICONS,
  type FieldIconKey,
} from "@/components/prior-auth/fieldIcons";
import { cn } from "@/utils/cn";

/**
 * A static copy of the web app's Request Details card
 * (components/prior-auth/PriorAuthFormPanel.tsx), filled in for the hero's
 * sample case. It uses the app's own card, border and input colours through
 * the `--nd-app-*` variables, so it follows light and dark the way the app
 * does. Decorative: nothing here is a real control.
 */

const fieldBox =
  "box-border rounded-md border border-[color:var(--nd-app-input-border)] bg-[var(--nd-app-card)] text-sm leading-5";

function FieldLabel({
  field,
  children,
  info,
}: {
  field: FieldIconKey;
  children: React.ReactNode;
  info?: boolean;
}) {
  const { Icon, color } = FIELD_ICONS[field];
  return (
    <div className="mb-1.5 flex items-center gap-1.5 text-xs leading-[1.33] text-[color:var(--nd-app-soft)]">
      <Icon aria-hidden="true" size={13} strokeWidth={1} color={color} />
      {children}
      {info && (
        <span className="ml-auto flex text-[color:var(--nd-app-faint)]">
          <Info aria-hidden="true" size={13} strokeWidth={1.75} />
        </span>
      )}
    </div>
  );
}

function Select({
  value,
  placeholder,
}: {
  value?: string;
  placeholder?: string;
}) {
  return (
    <div
      className={cn(
        fieldBox,
        "flex h-[38px] items-center justify-between gap-2 pl-2.5 pr-2",
      )}
    >
      <span
        className={cn(
          "min-w-0 truncate",
          value
            ? "text-[color:var(--nd-app-text)]"
            : "text-[color:var(--nd-app-muted)]",
        )}
      >
        {value ?? placeholder}
      </span>
      <span className="flex flex-shrink-0 text-[color:var(--nd-app-muted)]">
        <ChevronDown aria-hidden="true" size={16} strokeWidth={2} />
      </span>
    </div>
  );
}

function Collapsed({
  field,
  children,
}: {
  field: FieldIconKey;
  children: React.ReactNode;
}) {
  const { Icon, color } = FIELD_ICONS[field];
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--nd-app-border)] p-3 text-xs font-semibold leading-4">
      <span className="flex items-center gap-1.5">
        <Icon aria-hidden="true" size={13} strokeWidth={1} color={color} />
        {children}
      </span>
      <span className="flex text-[color:var(--nd-app-muted)]">
        <ChevronDown aria-hidden="true" size={16} strokeWidth={2} />
      </span>
    </div>
  );
}

export function RequestPreview() {
  return (
    <div className="relative min-w-0">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-10 -left-[60px] -right-[60px] -top-10 bg-[radial-gradient(ellipse_at_50%_50%,var(--nd-glow)_0%,transparent_70%)]"
      />
      <figure
        aria-label="The Request Details form in the NoteDoctor.AI web app"
        className="relative m-0 flex flex-col overflow-hidden rounded-lg border border-[color:var(--nd-app-border)] bg-[var(--nd-app-card)] text-[color:var(--nd-app-text)] [box-shadow:var(--nd-app-shadow)]"
      >
        <div className="mb-2 border-b border-[color:var(--nd-app-border)] px-6 pb-2 pt-6">
          <div className="text-sm font-semibold leading-5">Request Details</div>
        </div>

        <div className="flex flex-col gap-5 px-6 pb-4 pt-2">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <FieldLabel field="guidelines" info>
                Guidelines
              </FieldLabel>
              <Select value="Commercial" />
            </div>
            <div className="min-w-0">
              <FieldLabel field="state">State</FieldLabel>
              <div className="opacity-50">
                <Select placeholder="FL, CA, NY, etc." />
              </div>
              <div className="mt-1 text-xs leading-[1.33] text-[color:var(--nd-app-muted)]">
                State selection not required for Commercial guidelines
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <FieldLabel field="treatment">Pre-Auth Request</FieldLabel>
              <Select value="MRI lumbar spine" />
            </div>
            <div className="min-w-0">
              <FieldLabel field="cpt">CPT/HCPCS</FieldLabel>
              <div className={cn(fieldBox, "flex h-9 items-center px-3")}>
                72148
              </div>
            </div>
          </div>

          <div>
            <FieldLabel field="diagnosis">Diagnosis</FieldLabel>
            <div className={cn(fieldBox, "min-h-[100px] px-3 py-2")}>
              Low back pain radiating to the left leg for 8 weeks
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Collapsed field="history">Patient(s) Medical History</Collapsed>
            <Collapsed field="relevantHistory">
              Relevant Medical History
            </Collapsed>
          </div>
        </div>

        <div className="flex items-center gap-3 border-t border-[color:var(--nd-app-border)] px-6 py-4">
          <span className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-[#2563eb] text-sm font-medium text-white">
            <Send aria-hidden="true" size={20} strokeWidth={1} />
            Generate Authorization
          </span>
          <span className="box-border flex h-11 items-center rounded-lg border border-[color:var(--nd-app-danger-border)] px-4 text-sm font-medium text-[color:var(--nd-app-danger)]">
            Cancel
          </span>
        </div>
      </figure>
    </div>
  );
}
