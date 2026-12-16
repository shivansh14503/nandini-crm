import { CRM_MODULE_KEYS, moduleNavLabel, type CrmModuleKey, type FormConfigsPayload, type FormFieldDefinitionDto } from '@/types/formConfig.types';
import { isShownOnConvert } from '@/utils/convertLeadFields';
import { CONVERT_FIELD_NAMES, type ConvertModule } from '@/validations/convertLead.schema';
import { sharedFieldPlacements } from './configDraft';
import { sameFieldElsewhere } from './sameField';

/** Another form a field is on: a shared field's other copies, or the same field on another form (CRM-546). */
export interface FieldPlace {
    key: string;
    /** Form the place belongs to; 'convert' is the Convert Lead form. */
    module: CrmModuleKey | 'convert';
    /** Name of the form, as in the navbar. */
    name: string;
    /** Where it sits, e.g. "Overview › Lead Details" ("Contact section" on Convert Lead). */
    location: string;
    /** The field's label there, when it differs from this row's label. */
    otherLabel?: string;
    /** On the form's configuration but hidden from the form. */
    hidden: boolean;
}

// ── Places ───────────────────────────────────────────────────────────────────

const CONVERT_MODULES = Object.keys(CONVERT_FIELD_NAMES) as ConvertModule[];
const CONVERT_RECORD_LABELS: Record<ConvertModule, string> = { contacts: 'Contact', organizations: 'Organization', opportunities: 'Opportunity' };

/**
 * The other forms a field is on, in navbar order, then Convert Lead when it shows the field (`includeConvert: false`
 * leaves it out, on Convert Lead's own builder view):
 *  - a shared field: the forms its shared copies are on (CRM-471);
 *  - a field that isn't shared: the forms with the same field, same key AND same behaviour (CRM-546,
 *    `fieldDifferences` in sameField.ts). A field that only has the same name on another form gets nothing (CRM-543).
 */
export function fieldPlaces(configs: FormConfigsPayload, field: FormFieldDefinitionDto, { includeConvert = true } = {}): FieldPlace[] {
    const others = field.sharedFieldId
        ? sharedFieldPlacements(configs, field.sharedFieldId).filter((other) => other.module !== field.module && other.isActive && !other.isDeleted)
        : sameFieldElsewhere(configs, field, { includeShared: true });
    const differentLabel = (other: FormFieldDefinitionDto) => (other.label.trim().toLowerCase() !== field.label.trim().toLowerCase() ? other.label : undefined);

    const places: FieldPlace[] = CRM_MODULE_KEYS.flatMap((formModule) => {
        const other = others.find((f) => f.module === formModule);
        if (!other) return [];
        const tab = configs.moduleTabs[other.module]?.find((t) => t.key === other.tabKey)?.label ?? other.tabLabel ?? other.tabKey;
        return [{ key: formModule, module: formModule, name: moduleNavLabel(formModule), location: `${tab} › ${other.sectionLabel}`, otherLabel: differentLabel(other), hidden: !other.isVisibleInForm }];
    });

    if (includeConvert) {
        // Convert Lead shows the record forms' own fields: this one, or the same field of another record it collects.
        const records = CONVERT_MODULES.flatMap((record) => {
            const shown = record === field.module ? (isShownOnConvert(record, field) ? field : undefined) : others.find((f) => f.module === record && isShownOnConvert(record, f));
            return shown ? [{ record, shown }] : [];
        });
        if (records.length > 0) {
            places.push({
                key: 'convert',
                module: 'convert',
                name: 'Convert Lead',
                location: sectionsPhrase(records.map((r) => CONVERT_RECORD_LABELS[r.record])),
                otherLabel: records.map((r) => differentLabel(r.shown)).find(Boolean),
                hidden: false,
            });
        }
    }
    return places;
}

/** "Contact section", "Contact and Opportunity sections", "Contact, Organization and Opportunity sections". */
function sectionsPhrase(names: string[]): string {
    if (names.length === 1) return `${names[0]} section`;
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} sections`;
}

/** Tooltip line for one place. */
export function describePlace(place: FieldPlace): string {
    const where = place.module === 'convert' ? `Convert Lead form › ${place.location}` : `${place.name} form › ${place.location}`;
    const label = place.otherLabel ? ` · labelled '${place.otherLabel}'` : '';
    return `${where}${label}${place.hidden ? ' · hidden on that form' : ''}`;
}

