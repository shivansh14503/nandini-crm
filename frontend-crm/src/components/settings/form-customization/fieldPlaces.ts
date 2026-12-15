import { moduleNavLabel, type CrmModuleKey, type FormConfigsPayload, type FormFieldDefinitionDto } from '@/types/formConfig.types';
import { sharedFieldPlacements } from './configDraft';

/** Another form a shared field is on (CRM-471). */
export interface FieldPlace {
    key: string;
    /** Form the place belongs to. */
    module: CrmModuleKey;
    /** Name of the form, as in the navbar. */
    name: string;
    /** Where it sits, e.g. "Overview › Lead Details". */
    location: string;
    /** On the form's configuration but hidden from the form. */
    hidden: boolean;
}

/**
 * The other forms a shared field is on, in navbar order. Only a field linked to a shared field has any (CRM-543): a
 * field that merely has the same name or key on another form isn't shared, so nothing is said about it.
 */
export function fieldPlaces(configs: FormConfigsPayload, field: FormFieldDefinitionDto): FieldPlace[] {
    if (!field.sharedFieldId) return [];
    return sharedFieldPlacements(configs, field.sharedFieldId)
        .filter((other) => other.module !== field.module && other.isActive && !other.isDeleted)
        .map((other) => {
            const tab = configs.moduleTabs[other.module]?.find((t) => t.key === other.tabKey)?.label ?? other.tabLabel ?? other.tabKey;
            return {
                key: other.module,
                module: other.module,
                name: moduleNavLabel(other.module),
                location: `${tab} › ${other.sectionLabel}`,
                hidden: !other.isVisibleInForm,
            };
        });
}

/** Tooltip line for one place. */
export function describePlace(place: FieldPlace): string {
    return `${place.name} form › ${place.location}${place.hidden ? ' · hidden on that form' : ''}`;
}
