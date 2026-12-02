'use client';

import React, { useEffect } from 'react';
import { Box, Typography } from '@mui/material';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useFormContext, useWatch, type FieldValues, type Path } from 'react-hook-form';

import { SectionLabel } from '../SectionLabel';
import { ReadOnlyField } from '../ReadOnlyField';
import { lockedInputSx } from '../LockedInputs';
import { FormGrid, FormGridItem } from '../FormGrid';
import { formatAddressLine } from '@/utils/address';
import { countryIso2OrDefault } from '../AddressPrimitives';
import { RhfTextField } from './RhfTextField';
import { RhfPinCodeField } from './RhfPinCodeField';
import { RhfCheckbox } from './RhfCheckbox';
import { RhfCityField, RhfCountrySelect, RhfStateRegionField } from './RhfAddressFields';
import { DEFAULT_COUNTRY_CODE, getSubdivisionsByCountry } from '@/data/addressMaster';
import { useFormMode } from '@/context/FormModeContext';

export interface AddressFieldNames<T extends FieldValues> {
    address: Path<T>;
    city: Path<T>;
    state: Path<T>;
    postalCode: Path<T>;
    country: Path<T>;
}

export interface RhfAddressSectionProps<T extends FieldValues> {
    billingTitle?: string;
    shippingTitle?: string;
    streetLabel?: string;
    shippingStreetLabel?: string;
    billingFields?: AddressFieldNames<T>;
    shippingFields?: AddressFieldNames<T>;
    copyFieldName?: Path<T>;
    copyLabel?: string;
    /** Makes the left (billing / primary) column's fields required. */
    required?: boolean;
    disabled?: boolean;
    /**
     * Shows every field read-only in the locked look (values kept and saved), e.g. a quotation's address that follows
     * its organization. The copy checkbox gives way to `lockedNote`.
     */
    locked?: boolean;
    /** Shown with a lock icon in the right column's heading while `locked`. */
    lockedNote?: string;
}

const columnSx = { display: 'flex', flexDirection: 'column', gap: 2 } as const;
/** Heading row of each address column. Same fixed height on both sides, so the fields below line up. */
const headerRowSx = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 1,
    minHeight: 32,
    mb: 1,
} as const;

/** Country + State, City + PIN side by side within each address column; one column on phones. */
const ADDRESS_GRID_COLUMNS = { sm: 2 };

/** Copy-able field keys mirrored from billing to shipping. */
const MIRRORED_KEYS = ['address', 'country', 'state', 'city', 'postalCode'] as const;

/**
 * Universal two-column address section (billing/primary on the left, shipping/other on the right) built on the
 * ISO 3166 address master: country dropdown storing ISO2, country-filtered state/region, free-text city and a
 * country-aware postal code. The optional copy checkbox mirrors the left column into the right one.
 */
export function RhfAddressSection<T extends FieldValues>({
    billingTitle = 'BILLING ADDRESS',
    shippingTitle = 'SHIPPING ADDRESS',
    streetLabel = 'Street',
    shippingStreetLabel = 'Street',
    billingFields = {
        address: 'billingAddress' as Path<T>,
        city: 'billingCity' as Path<T>,
        state: 'billingState' as Path<T>,
        postalCode: 'billingPostalCode' as Path<T>,
        country: 'billingCountry' as Path<T>,
    },
    shippingFields = {
        address: 'shippingAddress' as Path<T>,
        city: 'shippingCity' as Path<T>,
        state: 'shippingState' as Path<T>,
        postalCode: 'shippingPostalCode' as Path<T>,
        country: 'shippingCountry' as Path<T>,
    },
    copyFieldName = 'copyAddressFromBilling' as Path<T>,
    copyLabel = 'Copy address from left',
    required = true,
    disabled: disabledProp = false,
    locked = false,
    lockedNote,
}: RhfAddressSectionProps<T>) {
    const disabled = disabledProp || locked;
    const { control, getValues, setValue } = useFormContext<T>();
    const { mode } = useFormMode();
    const copy = Boolean(useWatch({ control, name: copyFieldName }));

    const billingAddressVal = useWatch({ control, name: billingFields.address });
    const billingCityVal = useWatch({ control, name: billingFields.city });
    const billingStateVal = useWatch({ control, name: billingFields.state });
    const billingPostalCodeVal = useWatch({ control, name: billingFields.postalCode });
    const billingCountryVal = useWatch({ control, name: billingFields.country });

    // Mirror the left column into the right one while "copy" is checked (exact values; country defaults to India).
    useEffect(() => {
        if (!copy || mode === 'view') return;
        const opts = { shouldDirty: true, shouldValidate: true } as const;
        const source: Record<(typeof MIRRORED_KEYS)[number], unknown> = {
            address: billingAddressVal ?? '',
            country: billingCountryVal || DEFAULT_COUNTRY_CODE,
            state: billingStateVal ?? '',
            city: billingCityVal ?? '',
            postalCode: billingPostalCodeVal ?? '',
        };
        for (const key of MIRRORED_KEYS) {
            if (getValues(shippingFields[key]) !== source[key]) {
                setValue(shippingFields[key], source[key] as never, opts);
            }
        }
    }, [
        copy,
        mode,
        billingAddressVal,
        billingCityVal,
        billingStateVal,
        billingPostalCodeVal,
        billingCountryVal,
        getValues,
        setValue,
        shippingFields,
    ]);

    const [sStreet, sCity, sState, sPostal, sCountry] = useWatch({
        control,
        name: [shippingFields.address, shippingFields.city, shippingFields.state, shippingFields.postalCode, shippingFields.country],
    });

    const billingHasStates = getSubdivisionsByCountry(countryIso2OrDefault(billingCountryVal as string)).length > 0;
    const shippingLocked = copy || disabled;

    if (mode === 'view') {
        const billingLine = formatAddressLine({
            street: billingAddressVal as string,
            city: billingCityVal as string,
            state: billingStateVal as string,
            postalCode: billingPostalCodeVal as string,
            country: billingCountryVal as string,
        });
        const shippingLine = formatAddressLine({
            street: sStreet as string,
            city: sCity as string,
            state: sState as string,
            postalCode: sPostal as string,
            country: sCountry as string,
        });
        return (
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: { xs: 3, md: 4 } }}>
                {billingLine && (
                    <Box sx={columnSx}>
                        <SectionLabel icon={<PlaceOutlinedIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} />} label={billingTitle} sx={{ mb: 1 }} />
                        <ReadOnlyField label="Address" value={billingLine} copyable />
                    </Box>
                )}
                {shippingLine && (
                    <Box sx={columnSx}>
                        <SectionLabel icon={<LocalShippingOutlinedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-secondary)' }} />} label={shippingTitle} sx={{ mb: 1 }} />
                        <ReadOnlyField label="Address" value={shippingLine} copyable />
                    </Box>
                )}
            </Box>
        );
    }

    return (
        <Box
            sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
                gap: { xs: 3, md: 4 },
                ...(locked ? lockedInputSx : {}),
            }}
        >
            {/* ── Left Column: Billing Address ── */}
            <Box sx={columnSx}>
                <Box sx={headerRowSx}>
                    <SectionLabel
                        icon={<PlaceOutlinedIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} />}
                        label={billingTitle}
                        sx={{ mb: 0 }}
                    />
                </Box>
                <FormGrid columns={ADDRESS_GRID_COLUMNS}>
                    <RhfCountrySelect<T> name={billingFields.country} required={required} disabled={disabled} />
                    <RhfStateRegionField<T>
                        name={billingFields.state}
                        countryFieldName={billingFields.country}
                        required={required && billingHasStates}
                        disabled={disabled}
                    />
                    <RhfCityField<T>
                        name={billingFields.city}
                        countryFieldName={billingFields.country}
                        stateFieldName={billingFields.state}
                        required={required}
                        disabled={disabled}
                    />
                    <RhfPinCodeField<T>
                        name={billingFields.postalCode}
                        countryFieldName={billingFields.country}
                        required={required}
                        disabled={disabled}
                    />
                    <FormGridItem span="full">
                        <RhfTextField<T>
                            name={billingFields.address}
                            label={streetLabel}
                            required={required}
                            hint="Street address, building, premises"
                            multiline
                            expandable={false}
                            minRows={3}
                            maxRows={4}
                            placeholder="Enter street and building address..."
                            disabled={disabled}
                            fieldSize="lg"
                        />
                    </FormGridItem>
                </FormGrid>
            </Box>

            {/* ── Right Column: Shipping Address ── */}
            <Box sx={columnSx}>
                <Box sx={headerRowSx}>
                    <SectionLabel
                        icon={<LocalShippingOutlinedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-secondary)' }} />}
                        label={shippingTitle}
                        sx={{ mb: 0 }}
                    />
                    {locked ? (
                        lockedNote && (
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0, color: 'var(--mui-palette-text-secondary)' }}>
                                <LockOutlinedIcon sx={{ fontSize: 15, color: 'var(--mui-palette-text-muted)', flexShrink: 0 }} />
                                <Typography component="span" sx={{ fontSize: '0.78rem', fontWeight: 600 }}>
                                    {lockedNote}
                                </Typography>
                            </Box>
                        )
                    ) : (
                        /* The checkbox's own bottom margin would make this row taller than the left one. */
                        <Box sx={{ display: 'flex', alignItems: 'center', '& .MuiFormControlLabel-root': { mb: 0 } }}>
                            <RhfCheckbox<T> name={copyFieldName} label={copyLabel} />
                        </Box>
                    )}
                </Box>

                <FormGrid columns={ADDRESS_GRID_COLUMNS}>
                    <RhfCountrySelect<T> name={shippingFields.country} disabled={shippingLocked} />
                    <RhfStateRegionField<T>
                        name={shippingFields.state}
                        countryFieldName={shippingFields.country}
                        disabled={shippingLocked}
                    />
                    <RhfCityField<T>
                        name={shippingFields.city}
                        countryFieldName={shippingFields.country}
                        stateFieldName={shippingFields.state}
                        disabled={shippingLocked}
                    />
                    <RhfPinCodeField<T>
                        name={shippingFields.postalCode}
                        countryFieldName={shippingFields.country}
                        disabled={shippingLocked}
                    />
                    <FormGridItem span="full">
                        <RhfTextField<T>
                            name={shippingFields.address}
                            label={shippingStreetLabel}
                            hint="Delivery warehouse, facility, or office"
                            multiline
                            expandable={false}
                            minRows={3}
                            maxRows={4}
                            placeholder="Enter street and building address..."
                            disabled={shippingLocked}
                            fieldSize="lg"
                        />
                    </FormGridItem>
                </FormGrid>
            </Box>
        </Box>
    );
}
