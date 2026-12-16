'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import { DynamicFormField, FormGrid, sectionTitleCaseSx } from '@/components/forms';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { groupSections } from '@/utils/formConfig';
import { convertFieldName, convertShownFields, isConvertInput } from '@/utils/convertLeadFields';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '@/types/formConfig.types';
import { CONVERT_FIELD_NAMES, type ConvertModule } from '@/validations/convertLead.schema';
import { LeadLocked } from './LeadLocked';

export interface ConvertSection {
    sectionKey: string;
    sectionLabel: string;
    /** The section's fields Convert Lead shows, in the configured order. */
    fields: FormFieldDefinitionDto[];
}

/**
 * The sections a record's Convert Lead fields fall into: Convert Lead's own sections and order (Form Builder ›
 * Convert Lead; by default the record's form's), keeping the fields an admin put on Convert Lead (built-in and
 * custom). A section with none of them is left out. The Convert Lead form and the Form Builder's Convert Lead preview
 * both lay out from this, so they match.
 */
export function convertSections(configs: FormConfigsPayload | null, module: ConvertModule): ConvertSection[] {
    return groupSections(convertShownFields(configs, module)).map((s) => ({ sectionKey: s.sectionKey, sectionLabel: s.sectionLabel, fields: s.fields }));
}

/**
 * Sub-section heading inside a Convert Lead step card (each step is a section card; the record's own sections are
 * its sub-sections, split by a dashed rule). Not FormSection: that one re-reads the name from the record's form, while
 * Convert Lead names its sections on its own.
 */
const sectionHeadingSx = {
    fontWeight: 700,
    color: 'var(--mui-palette-text-secondary)',
    fontSize: '0.74rem',
    ...sectionTitleCaseSx,
    overflowWrap: 'anywhere',
    mb: 1.5,
} as const;

const subSectionSx = {
    minWidth: 0,
    '& + &': { pt: 2.5, borderTop: '1px dashed var(--mui-palette-border-main)' },
} as const;

export interface ConvertRecordSectionsProps {
    module: ConvertModule;
    /** Convert Lead's own input of each field it has one for, by the module's `fieldKey`. Other fields are drawn from their configuration. */
    fields: Readonly<Record<string, React.ReactNode>>;
}

/**
 * Lays out one record of the Convert Lead form the way the record's own form does: one 3-column grid per section of
 * that form (named as configured), fields in the configured order and at the width they have there. Must be rendered
 * inside the record's borrowed FormConfigProvider.
 */
export function ConvertRecordSections({ module, fields }: ConvertRecordSectionsProps) {
    const configs = useFormConfigs();
    const sections = convertSections(configs, module);
    // Before the configuration loads, Convert Lead's own inputs show in one grid.
    const groups: { sectionKey: string; sectionLabel: string; nodes: [string, React.ReactNode][] }[] = configs
        ? sections.map((s) => ({
              sectionKey: s.sectionKey,
              sectionLabel: s.sectionLabel,
              nodes: s.fields.map((f): [string, React.ReactNode] => [
                  f.fieldKey,
                  <LeadLocked key={f.fieldKey} name={convertFieldName(module, f)}>
                      {isConvertInput(module, f) ? fields[f.fieldKey] : <DynamicFormField field={f} name={convertFieldName(module, f)} />}
                  </LeadLocked>,
              ]),
          }))
        : [
              {
                  sectionKey: 'all',
                  sectionLabel: '',
                  nodes: Object.entries(fields).map(([key, node]): [string, React.ReactNode] => [
                      key,
                      <LeadLocked key={key} name={(CONVERT_FIELD_NAMES[module] as Record<string, string>)[key] ?? key}>{node}</LeadLocked>,
                  ]),
              },
          ];

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
            {groups.map((section) => (
                <Box key={section.sectionKey} sx={subSectionSx}>
                    {/* Every section is named (as Convert Lead names it); a section with no field turned on isn't listed at all. */}
                    {section.sectionLabel && <Typography sx={sectionHeadingSx}>{section.sectionLabel}</Typography>}
                    <FormGrid columns={3}>
                        {section.nodes.map(([key, node]) => (
                            <React.Fragment key={key}>{node}</React.Fragment>
                        ))}
                    </FormGrid>
                </Box>
            ))}
        </Box>
    );
}
