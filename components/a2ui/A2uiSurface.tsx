"use client";

import React, { useCallback, useId, useState } from "react";
import Select from "react-select";
import CreatableSelect from "react-select/creatable";
import { ArrowRight, Send } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button as UiButton } from "@/components/ui/button";
import { FIELD_ICONS, type FieldIconKey } from "@/components/prior-auth/fieldIcons";
import {
  FieldIcon,
  disabledSelectStyles,
  inputClass,
  labelClass,
  selectStyles,
  textareaClass,
} from "@/components/prior-auth/formControls";
import type { SelectOption } from "@/data/selectOptions";
import { cn } from "@/utils/cn";
import type { ActionMessage, ComponentNode } from "@/lib/a2ui/protocol";
import { isPathBinding } from "@/lib/a2ui/protocol";
import type { OptionSource } from "@/lib/a2ui/catalog";
import {
  buildAction,
  evaluate,
  evaluateString,
  failingChecks,
  type SurfaceState,
} from "@/lib/a2ui/surface";

/**
 * Renders one A2UI v1.0 surface with the prior-auth catalog
 * (lib/a2ui/catalog.ts). Every input is the same control the sidebar form
 * uses, so a form the assistant puts in the chat looks and behaves like the
 * one in the fly-out.
 *
 * Inputs are two-way bound: a change writes to the bound JSON Pointer through
 * `onDataChange` and never round-trips to the agent. A Button resolves its
 * action context against the current model and hands the resulting `action`
 * message to `onAction`.
 */

export interface A2uiSurfaceProps {
  surface: SurfaceState;
  optionSources: Record<OptionSource, SelectOption[]>;
  onDataChange: (pointer: string, value: unknown) => void;
  onAction: (action: ActionMessage) => void;
  /** Locks every input and button (e.g. once the request was generated). */
  readOnly?: boolean;
}

const MAX_DEPTH = 24;

interface RenderCtx extends A2uiSurfaceProps {
  blocking: Map<string, string[]>;
  hasBlocking: boolean;
  /** Components the user has changed; their failed checks show as errors. */
  touched: Set<string>;
}

export function A2uiSurface(props: A2uiSurfaceProps) {
  const checks = failingChecks(props.surface);
  const blocking = new Map<string, string[]>();
  for (const { componentId, message } of checks) {
    blocking.set(componentId, [...(blocking.get(componentId) ?? []), message]);
  }
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const { onDataChange } = props;
  // Inputs report through here, so a field's check reads as a hint until the
  // user has actually touched it.
  const trackedChange = useCallback(
    (pointer: string, value: unknown) => {
      const id = Object.values(props.surface.components).find(
        (c) => isPathBinding(c.value) && c.value["@path"] === pointer,
      )?.id;
      if (id) setTouched((t) => (t.has(id) ? t : new Set(t).add(id)));
      onDataChange(pointer, value);
    },
    [onDataChange, props.surface.components],
  );
  const ctx: RenderCtx = {
    ...props,
    onDataChange: trackedChange,
    blocking,
    hasBlocking: checks.length > 0,
    touched,
  };
  return (
    <div
      data-a2ui-surface={props.surface.surfaceId}
      className="flex flex-col gap-4"
      aria-label="Request form"
    >
      <Node id="root" ctx={ctx} depth={0} />
    </div>
  );
}

function Node({ id, ctx, depth }: { id: string; ctx: RenderCtx; depth: number }) {
  const node = ctx.surface.components[id];
  if (!node) {
    // Progressive rendering: a referenced child may not have arrived yet.
    return <div className="h-9 rounded-lg bg-muted animate-pulse" aria-hidden />;
  }
  if (depth > MAX_DEPTH) return null;
  const Impl = COMPONENTS[node.component];
  if (!Impl) {
    return (
      <div className="text-xs text-faint border border-dashed border-border rounded-md px-2 py-1">
        Unsupported component: {node.component}
      </div>
    );
  }
  return <Impl node={node} ctx={ctx} depth={depth} />;
}

type Impl = (p: { node: ComponentNode; ctx: RenderCtx; depth: number }) => React.ReactElement | null;

function childIds(node: ComponentNode): string[] {
  return Array.isArray(node.children) ? (node.children as unknown[]).filter((c): c is string => typeof c === "string") : [];
}

function pointerOf(value: unknown): string | null {
  return isPathBinding(value) ? value["@path"] : null;
}

function fieldIconOf(node: ComponentNode): FieldIconKey | null {
  const key = node["@metadata"]?.fieldIcon;
  return typeof key === "string" && key in FIELD_ICONS ? (key as FieldIconKey) : null;
}

function Label({ node, ctx }: { node: ComponentNode; ctx: RenderCtx }) {
  const icon = fieldIconOf(node);
  const text = evaluateString(node.label, ctx.surface.dataModel);
  if (!text) return null;
  return (
    <span className={labelClass}>
      {icon && <FieldIcon field={icon} />}
      {text}
    </span>
  );
}

function CheckMessages({ node, ctx }: { node: ComponentNode; ctx: RenderCtx }) {
  const msgs = ctx.blocking.get(node.id);
  if (!msgs?.length || ctx.readOnly) return null;
  // Untouched: a quiet hint for why the button waits. Touched: an error.
  return ctx.touched.has(node.id) ? (
    <p className="text-xs text-destructive mt-1" role="alert">
      {msgs[0]}
    </p>
  ) : (
    <p className="text-xs text-faint mt-1">{msgs[0]}</p>
  );
}

/** Minimal Markdown: **bold** only, which is all the agent's prose uses. */
function inlineMarkdown(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
  );
}

const Column: Impl = ({ node, ctx, depth }) => (
  <div className="flex flex-col gap-4">
    {childIds(node).map((id) => (
      <Node key={id} id={id} ctx={ctx} depth={depth + 1} />
    ))}
  </div>
);

const Row: Impl = ({ node, ctx, depth }) => {
  const ids = childIds(node);
  const allButtons = ids.every((id) => ctx.surface.components[id]?.component === "Button");
  if (allButtons) {
    // An action bar, like the sidebar form's footer: weighted buttons grow.
    return (
      <div className="flex items-center gap-3 pt-1">
        {ids.map((id) => {
          const w = ctx.surface.components[id]?.weight;
          return (
            <div key={id} className={cn(typeof w === "number" && w > 0 ? "flex-1" : "shrink-0")}>
              <Node id={id} ctx={ctx} depth={depth + 1} />
            </div>
          );
        })}
      </div>
    );
  }
  // A row of fields: two columns on wide screens, stacked on narrow ones --
  // the sidebar form's grid.
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {ids.map((id) => (
        <div key={id} className="min-w-0">
          <Node id={id} ctx={ctx} depth={depth + 1} />
        </div>
      ))}
    </div>
  );
};

const Card: Impl = ({ node, ctx, depth }) =>
  typeof node.child === "string" ? (
    <div className="rounded-lg border border-border bg-card p-4">
      <Node id={node.child} ctx={ctx} depth={depth + 1} />
    </div>
  ) : null;

const Divider: Impl = () => <hr className="border-border" />;

const Text: Impl = ({ node, ctx }) => {
  const text = evaluateString(node.text, ctx.surface.dataModel);
  return (
    <p className={cn(node.variant === "caption" ? "text-xs text-faint" : "text-sm text-foreground-soft")}>
      {inlineMarkdown(text)}
    </p>
  );
};

const TextField: Impl = ({ node, ctx }) => {
  const pointer = pointerOf(node.value);
  const value = evaluateString(node.value, ctx.surface.dataModel);
  const placeholder = evaluateString(node.placeholder, ctx.surface.dataModel);
  const inputId = useId();
  const onChange = (v: string) => pointer && ctx.onDataChange(pointer, v);
  const label = evaluateString(node.label, ctx.surface.dataModel);
  return (
    <div>
      <label htmlFor={inputId}>
        <Label node={node} ctx={ctx} />
      </label>
      {node.variant === "longText" ? (
        <Textarea
          id={inputId}
          aria-label={label}
          value={value}
          placeholder={placeholder}
          readOnly={ctx.readOnly || !pointer}
          className={textareaClass}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input
          id={inputId}
          aria-label={label}
          type={node.variant === "number" ? "number" : node.variant === "obscured" ? "password" : "text"}
          value={value}
          placeholder={placeholder}
          readOnly={ctx.readOnly || !pointer}
          className={inputClass}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      <CheckMessages node={node} ctx={ctx} />
    </div>
  );
};

function optionsFor(node: ComponentNode, ctx: RenderCtx): SelectOption[] {
  const src = node.options;
  return typeof src === "string" && src in ctx.optionSources ? ctx.optionSources[src as OptionSource] : [];
}

const RequestSelect: Impl = ({ node, ctx }) => {
  const instanceId = useId();
  const pointer = pointerOf(node.value);
  const value = evaluateString(node.value, ctx.surface.dataModel);
  const options = optionsFor(node, ctx);
  const disabled = !!evaluate(node.disabled, ctx.surface.dataModel);
  const label = evaluateString(node.label, ctx.surface.dataModel);
  return (
    <div>
      <Label node={node} ctx={ctx} />
      <Select
        isClearable
        aria-label={label}
        isDisabled={ctx.readOnly || disabled}
        options={options}
        value={options.find((o) => o.value === value) ?? (value ? { value, label: value } : null)}
        onChange={(v) => pointer && ctx.onDataChange(pointer, (v as SelectOption | null)?.value ?? "")}
        instanceId={instanceId}
        placeholder={evaluateString(node.placeholder, ctx.surface.dataModel)}
        classNamePrefix="react-select"
        styles={disabled ? disabledSelectStyles(true) : selectStyles}
      />
      <CheckMessages node={node} ctx={ctx} />
    </div>
  );
};

const RequestCreatableSelect: Impl = ({ node, ctx }) => {
  const instanceId = useId();
  const pointer = pointerOf(node.value);
  const value = evaluateString(node.value, ctx.surface.dataModel);
  const helper = evaluateString(node.helperText, ctx.surface.dataModel);
  const label = evaluateString(node.label, ctx.surface.dataModel);
  return (
    <div>
      <Label node={node} ctx={ctx} />
      <CreatableSelect
        isClearable
        aria-label={label}
        isDisabled={ctx.readOnly}
        options={optionsFor(node, ctx)}
        value={value ? { value, label: value } : null}
        onChange={(v) => pointer && ctx.onDataChange(pointer, (v as SelectOption | null)?.value ?? "")}
        instanceId={instanceId}
        placeholder={evaluateString(node.placeholder, ctx.surface.dataModel)}
        classNamePrefix="react-select"
        styles={selectStyles}
      />
      {helper && !ctx.readOnly && (
        <p className="relative text-xs text-faint mt-1">
          <span aria-hidden="true" className="absolute -left-2.5 top-0">*</span>
          {helper}
        </p>
      )}
      <CheckMessages node={node} ctx={ctx} />
    </div>
  );
};

const Button: Impl = ({ node, ctx }) => {
  const labelNode = typeof node.child === "string" ? ctx.surface.components[node.child] : undefined;
  const label = labelNode ? evaluateString(labelNode.text, ctx.surface.dataModel) : "";
  const primary = node.variant === "primary";
  const icon = node["@metadata"]?.icon;
  // A primary action submits the form, so it waits for the checks to pass.
  const disabled = ctx.readOnly || (primary && ctx.hasBlocking);
  const press = () => {
    const action = buildAction(ctx.surface, node);
    if (action) ctx.onAction(action);
  };
  return primary ? (
    <UiButton
      type="button"
      onClick={press}
      disabled={disabled}
      className="w-full h-11 px-5 bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm rounded-lg"
    >
      <span className="flex items-center gap-2">
        {icon === "send" && <Send size={18} strokeWidth={1} />}
        {label}
        {icon === "next" && <ArrowRight size={16} strokeWidth={1.7} />}
      </span>
    </UiButton>
  ) : (
    <UiButton
      type="button"
      variant="ghost"
      onClick={press}
      disabled={disabled}
      className="h-11 px-4 text-foreground-soft hover:bg-accent font-medium text-sm rounded-lg border border-border"
    >
      {label}
    </UiButton>
  );
};

const COMPONENTS: Record<string, Impl> = {
  Column,
  Row,
  Card,
  Divider,
  Text,
  TextField,
  Button,
  RequestSelect,
  RequestCreatableSelect,
};
