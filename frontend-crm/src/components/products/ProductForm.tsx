'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { FormProvider, useWatch, type Path } from 'react-hook-form';
import InventoryOutlinedIcon from '@mui/icons-material/InventoryOutlined';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';

import { type BreadcrumbItem } from '../common/AppBreadcrumbs';
import { type FormTabDefinition } from '../common/Drawer';
import { ROUTES } from '@/config/constants';

import { useRecordReturn } from '@/hooks/useRecordReturn';
import { productFormSchema } from '@/validations';
import { FOLLOW_DISCOUNT_POLICY, MAX_DISCOUNT_OPTIONS } from '@/lib/line-items/discountBenefit';
import { ACTIVE_PRODUCT_STATUS, type ProductFormData } from '@/types/product.types';
import { productService } from '@/services';
import { ApiClientError } from '@/services/apiClient';
import { useProduct, useProductManufacturers } from '@/hooks/queries/useProducts';
import { KEEP_USER_EDITS, recordSaveGate, useDuplicateFieldCheck, useRecordFormSync } from '@/components/forms/rhf';
import { useDuplicateConfirm } from '@/components/forms/useDuplicateConfirm';
import { FORM_CONFIGS_QUERY_KEY, useDropdownOptions } from '@/hooks/queries/useFormConfigs';
import { PRODUCT_CATEGORIES } from '@/types/lead.types';

// Reusable Form Primitives
import {
    CommonFormLayout,
    AppToast,
    FIELD_MAX_LENGTH,
    FormGrid,
    FormGridItem,
    FormSection,
    RhfTextField,
    RhfSelect,
    RhfPercentageField,
    RhfAmountField,
    RhfSuggestField,
    useRhfForm,
} from '@/components/forms';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { DynamicModuleCustomFields } from '@/components/forms/DynamicModuleCustomFields';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { ProductStatusSection, type SavedProductStatus } from './ProductStatusSection';
import { LINE_ITEM_TAX_RATE_CATEGORY, LINE_ITEM_TAX_RATES } from '@/lib/line-items';
import { serverFieldErrorType } from '@/components/forms/FieldNotice';
import { DuplicateNoticesProvider } from '@/components/forms/DuplicateNotices';

// ─── Option Lists ──────────────────────────────────────────────────────────────
// Fallbacks only: inside the FormConfigProvider every dropdown offers the admin's options. Product Category is the
// shared list of leads and opportunities (shared_product_category), with the same fallback.
const PRODUCT_TYPES = [
    'Product',
    'Software',
    'Service',
    'Bundle',
    'Subscription',
    'License',
    'Other',
];

/** The Manufacturer dropdown (Form Builder › Dropdowns): a new manufacturer typed here is added to it on save. */
const MANUFACTURER_CATEGORY = 'product_manufacturer';
const NO_MANUFACTURERS: readonly string[] = [];
const YES_NO_OPTIONS = ['Yes', 'No'];

// ─── Default Form State ────────────────────────────────────────────────────────
/** The product form's fields a duplicate rule can be on. */
const PRODUCT_DUPLICATE_FIELDS = ['productName', 'manufacturer', 'hsnCode'] as const;

const DEFAULT_FORM: ProductFormData = {
    productName: '',
    hsnCode: '',
    productCategory: '',
    type: '',
    manufacturer: '',
    taxRate: '',
    discount: '',
    cost: '',
    mrp: '',
    msp: '',
    contractCreate: 'No',
    contractTitle: '',
    showTallySerial: 'No',
    tallySerialRequired: 'No',
    multipleTallySerials: 'No',
    maxDiscount: FOLLOW_DISCOUNT_POLICY,
    maxDiscountPercent: '',
    description: '',
    termsAndConditions: '',
    status: ACTIVE_PRODUCT_STATUS,
    inactivityReason: '',
};

// ─── Single Source of Truth for Product Form Tabs ─────────────────────────────
export const PRODUCT_FORM_TABS: FormTabDefinition[] = [
    {
        id: 'overview',
        label: 'Overview',
        icon: <InventoryOutlinedIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} />,
    },
];

// ─── Props ─────────────────────────────────────────────────────────────────────
export interface ProductFormProps {
    mode?: 'create' | 'edit' | 'view';
    initialData?: Partial<ProductFormData>;
    productId?: string;
    breadcrumbItems?: BreadcrumbItem[];
}

export default function ProductForm({
    mode = 'create',
    initialData,
    productId,
    breadcrumbItems,
}: ProductFormProps) {
    const router = useRouter();
    const recordReturn = useRecordReturn('products');
    const queryClient = useQueryClient();

    const { methods, toast, showToast, closeToast, createSubmitHandler, stepwise } =
        useRhfForm<ProductFormData>({
            schema: productFormSchema,
            module: 'products',
            defaultValues: { ...DEFAULT_FORM, ...initialData },
            dropdownDefaults: { enabled: mode === 'create', keep: initialData },
        });

    const { reset, control, formState } = methods;
    // A save that matches a duplicate rule's warning asks "Save anyway?" (DAT-01).
    const { dialog: duplicateDialog, saveWithDuplicateConfirm } = useDuplicateConfirm();
    // The product name, manufacturer and HSN code are checked against the duplicate rules as they are typed, like every
    // record form's rule fields.
    const { notices: duplicateNotices } = useDuplicateFieldCheck(methods, { module: 'products', fields: PRODUCT_DUPLICATE_FIELDS, recordId: productId, enabled: mode !== 'view' });
    const { isDirty, isSubmitting } = formState;
    const productName = useWatch({ control, name: 'productName' });
    const [recordCode, setRecordCode] = useState('');
    // The saved Status (with Inactive Since and who set it), shown by the Status section.
    const [savedStatus, setSavedStatus] = useState<SavedProductStatus | null>(null);
    const showNumber = useShowRecordNumber();
    // Manufacturer: the options of the Manufacturer dropdown, with how many products carry each (only the editable
    // form asks for the counts). Manufacturers on products from before the dropdown are offered too.
    const manufacturerOptions = useDropdownOptions(MANUFACTURER_CATEGORY, NO_MANUFACTURERS, 'products');
    // The Tax Rate dropdown: the same options line items offer as GST (Jira CRM-111).
    const taxRateOptions = useDropdownOptions(LINE_ITEM_TAX_RATE_CATEGORY, LINE_ITEM_TAX_RATES, 'products');
    const { data: manufacturers, isLoading: manufacturersLoading } = useProductManufacturers(mode !== 'view');
    const manufacturerSuggestions = React.useMemo(() => {
        const counts = new Map((manufacturers ?? []).map((m) => [m.name.toLowerCase(), m.products]));
        const names = [...manufacturerOptions];
        const seen = new Set(names.map((n) => n.toLowerCase()));
        for (const m of manufacturers ?? []) if (!seen.has(m.name.toLowerCase())) names.push(m.name);
        return names.map((value) => {
            const count = counts.get(value.toLowerCase());
            return { value, detail: count ? `${count} ${count === 1 ? 'product' : 'products'}` : undefined };
        });
    }, [manufacturerOptions, manufacturers]);

    const defaultBreadcrumbs: BreadcrumbItem[] = [
        { label: 'Inventory' },
        { label: 'Product Catalog', href: ROUTES.PRODUCTS },
        {
            label:
                mode !== 'create'
                    ? productName
                        ? `${mode === 'view' ? 'View' : 'Edit'}: ${productName}`
                        : `${mode === 'view' ? 'View' : 'Edit'} Product`
                    : 'Create Product',
        },
    ];

    // The saved product, through the query its page and drawer share (CRM-157): from a list, its row draws the form at
    // once and the record refreshes it; a refresh keeps what the user has changed.
    const productQuery = useProduct(productId, { placeholderFromList: true });
    const load = useRecordFormSync(productId, productQuery, (found, { keepEdits }) => {
        reset({ ...DEFAULT_FORM, ...found }, keepEdits ? KEEP_USER_EDITS : undefined);
        setRecordCode(found.productCode ?? '');
        setSavedStatus({ status: found.status, inactiveSince: found.inactiveSince, inactivatedBy: found.inactivatedBy });
    });

    const handleSave = createSubmitHandler(async (values) => {
        // Only the record itself is saved over, never values built from its list row.
        if (!load.complete) return;
        try {
            let saved: { id: string } | undefined;
            let message = '';
            if (mode === 'create') {
                saved = await saveWithDuplicateConfirm((duplicateAck) => productService.create(values, { duplicateAck }));
                message = 'Product created successfully!';
            } else if (productId) {
                saved = await saveWithDuplicateConfirm((duplicateAck) => productService.update(productId, values, { duplicateAck }));
                message = 'Product updated successfully!';
            }
            // Went back from the duplicate warning: nothing saved, the form stays as it is.
            if (message && saved === undefined) return;
            reset(values);
            // A new manufacturer was added to the Manufacturer dropdown: offer it on the next product right away.
            if (values.manufacturer?.trim()) void queryClient.invalidateQueries({ queryKey: FORM_CONFIGS_QUERY_KEY });
            recordReturn.afterSave({ listPath: ROUTES.PRODUCTS, message, severity: 'success', recordId: saved?.id ?? productId });
        } catch (err: unknown) {
            let message = err instanceof Error ? err.message : 'Failed to save product.';
            if (err instanceof ApiClientError) {
                // 400 / 409 responses name the offending fields (e.g. a product name already in use): mark them inline.
                const fieldErrors = (err.details?.errors ?? []).filter((e) => e.path?.[0]);
                fieldErrors.forEach((fieldErr) => {
                    methods.setError(fieldErr.path.join('.') as Path<ProductFormData>, { type: serverFieldErrorType(err), message: fieldErr.message });
                });
                if (fieldErrors.length > 0) message = fieldErrors[0].message || message;
            }
            showToast(message, 'error');
        }
    });

    const handleDiscard = () => recordReturn.leave(ROUTES.PRODUCTS, productId);

    return (
        <FormProvider {...methods}>
            <DuplicateNoticesProvider notices={duplicateNotices}>
                <FormConfigProvider module="products">
                    <CommonFormLayout
                        loading={load.loading}
                        isDirty={isDirty}
                        {...recordSaveGate(mode, load)}
                        breadcrumbItems={breadcrumbItems || defaultBreadcrumbs}
                        tabs={PRODUCT_FORM_TABS}
                        activeTab="overview"
                        onCancel={handleDiscard}
                        onSave={mode === 'view' ? () => router.push(ROUTES.PRODUCT_EDIT(productId!)) : handleSave}
                        submitting={isSubmitting}
                        saveLabel={mode === 'view' ? 'Edit Product' : mode === 'edit' ? 'Update Product' : 'Save Product'}
                        stepwise={stepwise}
                        cancelLabel={mode === 'view' ? 'Back' : 'Cancel'}
                        recordView={{
                            title: productName || '',
                            code: showNumber('product') ? recordCode : undefined,
                            editHref: productId ? ROUTES.PRODUCT_EDIT(productId) : undefined,
                            editLabel: 'Edit Product',
                            backHref: ROUTES.PRODUCTS,
                        }}
                        mode={mode}
                        toast={
                            <AppToast
                                open={toast.open}
                                message={toast.message}
                                severity={toast.severity}
                                onClose={closeToast}
                            />
                        }
                    >
                        {/* ════════════════════════════════════════════════
                            Section 1: Product Information
                           ════════════════════════════════════════════════ */}
                        <FormSection icon={<LocalOfferOutlinedIcon sx={{ fontSize: 18 }} />} label="Product Information">
                            <FormGrid columns={3}>
                                <RhfTextField<ProductFormData>
                                    name="productName"
                                    label="Product Name"
                                    required
                                    placeholder="Enter product name"
                                    notice={duplicateNotices.productName}
                                />
                                <RhfSelect<ProductFormData>
                                    name="productCategory"
                                    label="Product Category"
                                    placeholder="Select Product Category"
                                    options={PRODUCT_CATEGORIES}
                                />
                                <RhfSelect<ProductFormData>
                                    name="type"
                                    label="Type"
                                    placeholder="Select Type"
                                    options={PRODUCT_TYPES}
                                />
                                {/* Pick a manufacturer of the dropdown, or type a new one (saving adds it to the dropdown). */}
                                <RhfSuggestField<ProductFormData>
                                    name="manufacturer"
                                    label="Manufacturer"
                                    placeholder="Pick or type a manufacturer"
                                    suggestions={manufacturerSuggestions}
                                    loading={manufacturersLoading && manufacturerSuggestions.length === 0}
                                    fieldSize="md"
                                    maxLength={FIELD_MAX_LENGTH.personName}
                                    notice={duplicateNotices.manufacturer}
                                />
                                <RhfTextField<ProductFormData>
                                    name="hsnCode"
                                    label="HSN Code"
                                    placeholder="e.g. 84715000"
                                    notice={duplicateNotices.hsnCode}
                                />
                            </FormGrid>
                        </FormSection>


                        {/* ════════════════════════════════════════════════
                            Section 2: Pricing & Tax
                           ════════════════════════════════════════════════ */}
                        <FormSection icon={<LocalOfferOutlinedIcon sx={{ fontSize: 18 }} />} label="Pricing & Tax">
                            <FormGrid columns={3}>
                                {/* ── Prices ── */}
                                <RhfAmountField<ProductFormData>
                                    name="cost"
                                    label="Cost (₹)"
                                    hint="Purchase / landed cost"
                                    placeholder="0.00"
                                    fieldSize="sm"
                                />
                                <RhfAmountField<ProductFormData>
                                    name="mrp"
                                    label="MRP (₹)"
                                    hint="Maximum Retail Price"
                                    placeholder="0.00"
                                    fieldSize="sm"
                                />
                                <RhfAmountField<ProductFormData>
                                    name="msp"
                                    label="MSP (₹)"
                                    hint="Minimum Selling Price"
                                    placeholder="0.00"
                                    fieldSize="sm"
                                />

                                {/* ── Tax ── */}
                                <RhfSelect<ProductFormData>
                                    name="taxRate"
                                    label="Tax Rate"
                                    placeholder="Select Tax Rate"
                                    options={taxRateOptions}
                                />
                                <RhfPercentageField<ProductFormData>
                                    name="discount"
                                    label="Discount (%)"
                                    hint="e.g. 10 for 10%"
                                    placeholder="0"
                                />

                                <RhfSelect<ProductFormData>
                                    name="contractCreate"
                                    alwaysSet
                                    label="Contract Create"
                                    options={YES_NO_OPTIONS}
                                />
                                {/* CRM-466: the title contracts for this product take, offered in the contract form. Shown, required
                                    and emptied by Contract Create Yes through the Field Rules (CRM-607). */}
                                <RhfTextField<ProductFormData>
                                    name="contractTitle"
                                    label="Contract Title"
                                    maxLength={FIELD_MAX_LENGTH.option}
                                    hint="Offered as the Contract Title in the contract form"
                                    placeholder="e.g. Tally AMC"
                                />

                                {/* CRM-537: the form's field rule shows the two below only while this is Yes. */}
                                <RhfSelect<ProductFormData>
                                    name="showTallySerial"
                                    alwaysSet
                                    label="Show Tally Serial No"
                                    hint="Yes: opportunity line items show its Tally Serial No"
                                    options={YES_NO_OPTIONS}
                                />

                                <RhfSelect<ProductFormData>
                                    name="tallySerialRequired"
                                    alwaysSet
                                    label="Tally Serial Required"
                                    hint="Yes: the shown Tally Serial No must be filled at every save"
                                    options={YES_NO_OPTIONS}
                                />

                                <RhfSelect<ProductFormData>
                                    name="multipleTallySerials"
                                    alwaysSet
                                    label="Multiple Tally Serials"
                                    hint="Yes: a line item can hold more than one Tally Serial No"
                                    options={YES_NO_OPTIONS}
                                />

                                {/* CRM-698: how the discount policy checks this product's opportunity lines. The form's field
                                    rule shows and requires Maximum Discount (%) only for Own limit. */}
                                <RhfSelect<ProductFormData>
                                    name="maxDiscount"
                                    alwaysSet
                                    label="Maximum Discount"
                                    hint="Exempted: never needs approval for its discount"
                                    options={[...MAX_DISCOUNT_OPTIONS]}
                                />
                                <RhfPercentageField<ProductFormData>
                                    name="maxDiscountPercent"
                                    label="Maximum Discount (%)"
                                    hint="Permissible discount, in place of the policy's default"
                                    placeholder="e.g. 5"
                                />
                            </FormGrid>
                        </FormSection>


                        {/* ════════════════════════════════════════════════
                            Section 3: Description & Terms
                           ════════════════════════════════════════════════ */}
                        <FormSection icon={<DescriptionOutlinedIcon sx={{ fontSize: 18 }} />} label="Description & Terms">
                            <FormGrid columns={2}>
                                <FormGridItem>
                                    <RhfTextField<ProductFormData>
                                        name="description"
                                        label="Description"
                                        multiline
                                        placeholder="Enter product description..."
                                    />
                                </FormGridItem>
                                <FormGridItem>
                                    <RhfTextField<ProductFormData>
                                        name="termsAndConditions"
                                        label="Terms and Conditions"
                                        multiline
                                        placeholder="Enter terms and conditions..."
                                    />
                                </FormGridItem>
                            </FormGrid>
                        </FormSection>
                        {/* A new product starts Active: the Status is changed when editing (Admins only). */}
                        {mode !== 'create' && <ProductStatusSection saved={savedStatus} />}
                        <DynamicModuleCustomFields module="products" tabKey="overview" sx={{ px: 0, pb: 0 }} />
                    </CommonFormLayout>
                    {duplicateDialog}
                </FormConfigProvider>
            </DuplicateNoticesProvider>
        </FormProvider>
    );
}
