import { evaluateConditions, validateConditions, type ConditionContext, type ConditionField, type ConditionGroup } from '../conditions/core/conditions.js';
import { businessConditionContext } from '../conditions/conditions.validator.js';
import { getValue, showRuleFields, type DocumentIssue, type ShowRule, type ShowRuleEntry } from './document/index.js';
import type { PdfContext, PdfFieldDefinition } from './pdf.types.js';

/**
 * Show / hide rules of a PDF template (CRM-420) on the server: checked against the field registry when a template is
 * saved, and evaluated with the shared condition engine when a record prints.
 */

/** A rule's conditions as the engine's tree (the document schema keeps the operator as plain text). */
const treeOf = (rule: ShowRule) => rule.when as ConditionGroup;

/** What is wrong with the rules' conditions (unknown field, a test the field doesn't take, a missing value). */
export function showRuleIssues(entries: readonly ShowRuleEntry[], fields: readonly PdfFieldDefinition[]): DocumentIssue[] {
    const conditionFields: ConditionField[] = showRuleFields(fields);
    return entries.flatMap(({ rule, path }) =>
        validateConditions(treeOf(rule), conditionFields).map((problem) => ({ path: [...path, 'showWhen', 'when', ...problem.path.flatMap((i) => ['conditions', i])], message: `Show / hide rule: ${problem.message}` })),
    );
}

/**
 * Tells the renderer whether a rule lets its part print for this record. Dates and numbers are read from the context's
 * unformatted values (`raw`), other fields from their printed text. `today` pins the day date tests count from (the
 * golden renders); without it, today on the business calendar.
 */
export function showRuleEvaluator(context: PdfContext, fields: readonly PdfFieldDefinition[], today?: string): (rule: ShowRule) => boolean {
    const conditionFields: ConditionField[] = showRuleFields(fields);
    const numeric = new Set(conditionFields.filter((f) => f.kind === 'number').map((f) => f.key));
    const read: ConditionContext['getValue'] = (_record, key) => {
        const raw = context.raw?.[key];
        if (raw) return raw.value;
        const text = getValue(context as unknown as Record<string, unknown>, key);
        return numeric.has(key) ? text.replace(/[^\d.-]/g, '') : text;
    };
    const base = businessConditionContext(read);
    const conditionContext = today ? { ...base, today } : base;
    return (rule) => {
        const matched = evaluateConditions(treeOf(rule), context, conditionFields, conditionContext).matched;
        return rule.action === 'show' ? matched : !matched;
    };
}
