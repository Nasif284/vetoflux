import { useState } from "react";
import { defaultErrorCopy } from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { CodeBlock } from "../../../shared/ui/code-block.tsx";
import { Drawer } from "../../../shared/ui/drawer.tsx";
import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import { Table, TableBody } from "../../../shared/ui/table.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import type { IRuleTemplate } from "../interfaces/policies.interfaces.ts";
import { useRuleTemplates } from "../hooks/use-rule-templates.ts";
import { fillRuleTemplate, type TemplateDraftRule } from "../lib/fill-rule-template.ts";
import { RuleActionBadge } from "./rule-action-badge.tsx";

export interface IRuleTemplatesDrawerProps {
  readonly existingRuleKeys: ReadonlySet<string>;
  readonly onAddRule: (rule: TemplateDraftRule) => void;
  readonly onClose: () => void;
}

type TemplateCategory = IRuleTemplate["category"];

const CATEGORY_FILTERS: readonly {
  readonly value: TemplateCategory | null;
  readonly label: string;
}[] = [
  { value: null, label: "All" },
  { value: "sql", label: "sql" },
  { value: "payments", label: "payments" },
  { value: "pii", label: "pii" },
  { value: "injection", label: "injection" },
  { value: "budget", label: "budget" },
  { value: "general", label: "general" },
];

export function RuleTemplatesDrawer({
  existingRuleKeys,
  onAddRule,
  onClose,
}: IRuleTemplatesDrawerProps) {
  const [selectedCategory, setSelectedCategory] = useState<TemplateCategory | null>(null);
  const [valuesByTemplate, setValuesByTemplate] = useState<
    Readonly<Record<string, Readonly<Record<string, string>>>>
  >({});
  const [errorsByTemplate, setErrorsByTemplate] = useState<
    Readonly<Record<string, Readonly<Record<string, string>>>>
  >({});

  const templatesQuery = useRuleTemplates(selectedCategory);

  const handleParamChange = (templateId: string, paramName: string, value: string) => {
    setValuesByTemplate((prev) => ({
      ...prev,
      [templateId]: {
        ...(prev[templateId] ?? {}),
        [paramName]: value,
      },
    }));
    setErrorsByTemplate((prev) => {
      const existing = prev[templateId];
      if (existing?.[paramName] === undefined) {
        return prev;
      }
      const nextTemplateErrors = Object.fromEntries(
        Object.entries(existing).filter(([key]) => key !== paramName),
      );
      return { ...prev, [templateId]: nextTemplateErrors };
    });
  };

  const handleAddTemplate = (template: IRuleTemplate) => {
    const rawValues = valuesByTemplate[template.id] ?? {};
    const result = fillRuleTemplate(template, rawValues, existingRuleKeys);
    if (!result.ok) {
      setErrorsByTemplate((prev) => ({
        ...prev,
        [template.id]: result.errors,
      }));
      return;
    }
    onAddRule(result.rule);
    onClose();
  };

  const renderContent = () => {
    if (templatesQuery.isPending) {
      return (
        <Table>
          <TableBody>
            <SkeletonRows rows={4} columns={1} />
          </TableBody>
        </Table>
      );
    }

    if (templatesQuery.isError) {
      const display = defaultErrorCopy(classifyError(templatesQuery.error));
      return (
        <Banner
          tone="blocked"
          title={display.title}
          message={display.message}
          action={
            <Button
              variant="ghost"
              size="sm"
              className="-mt-6 -mr-8"
              onClick={() => {
                void templatesQuery.refetch();
              }}
            >
              Retry
            </Button>
          }
        />
      );
    }

    const templates = templatesQuery.data.items;
    if (templates.length === 0) {
      return <p className="text-body text-text-secondary">No templates in this category yet.</p>;
    }

    const hasParameters = templates.some((template) => template.parameters.length > 0);

    return (
      <div className="flex flex-col gap-12">
        {templates.map((template) => {
          const templateValues = valuesByTemplate[template.id] ?? {};
          const templateErrors = errorsByTemplate[template.id] ?? {};
          return (
            <div
              key={template.id}
              className="flex flex-col gap-12 rounded-md border border-border-strong bg-bg-page px-16 py-12"
            >
              <div className="flex items-start justify-between gap-12">
                <div className="flex min-w-0 flex-col gap-2">
                  <span className="text-body-strong text-text-primary">{template.name}</span>
                  <span className="font-mono text-mono-small text-text-tertiary">
                    {template.key}
                  </span>
                </div>
                <RuleActionBadge action={template.defaultAction} />
              </div>

              <p className="text-small text-text-secondary">{template.description}</p>

              <CodeBlock
                title="expression template"
                code={template.expressionTemplate}
                copyLabel={`Copy ${template.key} expression`}
              />

              {template.parameters.length > 0 ? (
                <div className={`grid grid-cols-1 gap-12 ${template.parameters.length > 1 ? "sm:grid-cols-2" : ""}`.trim()}>
                  {template.parameters.map((param) => {
                    const defaultText = param.default === null ? "" : String(param.default);
                    const value = templateValues[param.name] ?? defaultText;
                    const error = templateErrors[param.name];
                    const hint =
                      param.default === null
                        ? param.type === "number"
                          ? "Number · required"
                          : "Text · required"
                        : param.type === "number"
                          ? `Number · default ${String(param.default)}`
                          : `Text · default ${String(param.default)}`;
                    return (
                      <TextField
                        key={param.name}
                        id={`tpl-${template.id}-${param.name}`}
                        label={param.name}
                        value={value}
                        error={error}
                        help={error === undefined ? hint : undefined}
                        onChange={(event) => {
                          handleParamChange(template.id, param.name, event.target.value);
                        }}
                      />
                    );
                  })}
                </div>
              ) : null}

              <div className="flex items-center">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    handleAddTemplate(template);
                  }}
                >
                  Add to draft
                </Button>
              </div>
            </div>
          );
        })}

        {hasParameters ? (
          <p className="text-small text-text-tertiary">
            After adding, rename the fields to match your tool, for example args.amount_inr.
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <Drawer
      title="Rule templates"
      description="Start a rule from a tested pattern, then adjust its condition to your tools"
      isWide
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="flex flex-col gap-12">
        <div className="flex flex-wrap items-center gap-6">
          {CATEGORY_FILTERS.map((filter) => {
            const isSelected = selectedCategory === filter.value;
            return (
              <button
                key={filter.label}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setSelectedCategory(filter.value);
                }}
                className={`cursor-pointer rounded-full border px-8 py-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action-primary ${
                  isSelected
                    ? "border-border-strong bg-bg-muted text-small-medium text-text-primary"
                    : "border-border-default bg-bg-page text-small text-text-secondary hover:border-border-strong hover:text-text-primary"
                }`}
              >
                {filter.label}
              </button>
            );
          })}
        </div>

        {renderContent()}
      </div>
    </Drawer>
  );
}
