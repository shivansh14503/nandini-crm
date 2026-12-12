import React from 'react';
import TitleRoundedIcon from '@mui/icons-material/TitleRounded';
import NotesRoundedIcon from '@mui/icons-material/NotesRounded';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import HorizontalRuleRoundedIcon from '@mui/icons-material/HorizontalRuleRounded';
import HeightRoundedIcon from '@mui/icons-material/HeightRounded';
import InsertPageBreakOutlinedIcon from '@mui/icons-material/InsertPageBreakOutlined';
import ShortTextRoundedIcon from '@mui/icons-material/ShortTextRounded';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import FunctionsRoundedIcon from '@mui/icons-material/FunctionsRounded';
import AbcRoundedIcon from '@mui/icons-material/AbcRounded';
import GavelOutlinedIcon from '@mui/icons-material/GavelOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import NumbersRoundedIcon from '@mui/icons-material/NumbersRounded';
import DrawOutlinedIcon from '@mui/icons-material/DrawOutlined';
import AccountBalanceOutlinedIcon from '@mui/icons-material/AccountBalanceOutlined';
import GridOnOutlinedIcon from '@mui/icons-material/GridOnOutlined';
import ViewColumnOutlinedIcon from '@mui/icons-material/ViewColumnOutlined';
import QrCode2RoundedIcon from '@mui/icons-material/QrCode2Rounded';
import { type BlockType } from '@/lib/pdf-document';
import { PDF_MODULE_LABELS, type PdfModule } from '@/types/pdfTemplate.types';

/** "quotation" / "contract": the record a module's templates print, in running text. */
export const recordNoun = (module: PdfModule) => PDF_MODULE_LABELS[module].toLowerCase();

/** The company whose details, branding and bank accounts a module's PDFs print (Admin › Company Details). */
export const ISSUER_TEXT: Record<PdfModule, string> = {
    QUOTATION: 'the company the quotation is issued from',
    CONTRACT: 'your main company',
    OPPORTUNITY: 'your main company',
    LEAD: 'your main company',
    ORGANIZATION: 'your main company',
    CONTACT: 'your main company',
    TICKET: 'your main company',
    DEVELOPMENT_PROJECT: 'your main company',
};

/** Icons, descriptions and palette groups of the builder's blocks. */

export const BLOCK_ICONS: Record<BlockType, React.ComponentType<{ sx?: object; fontSize?: 'small' | 'inherit' | 'medium' }>> = {
    title: TitleRoundedIcon,
    text: NotesRoundedIcon,
    image: ImageOutlinedIcon,
    divider: HorizontalRuleRoundedIcon,
    spacer: HeightRoundedIcon,
    pageBreak: InsertPageBreakOutlinedIcon,
    field: ShortTextRoundedIcon,
    detailsList: ListAltOutlinedIcon,
    address: PlaceOutlinedIcon,
    lineItems: TableChartOutlinedIcon,
    totals: FunctionsRoundedIcon,
    amountInWords: AbcRoundedIcon,
    terms: GavelOutlinedIcon,
    customFields: TuneOutlinedIcon,
    bankDetails: AccountBalanceOutlinedIcon,
    pageNumber: NumbersRoundedIcon,
    signature: DrawOutlinedIcon,
    code: QrCode2RoundedIcon,
    table: GridOnOutlinedIcon,
    columns: ViewColumnOutlinedIcon,
};

export const BLOCK_DESCRIPTIONS: Record<BlockType, string> = {
    title: 'A heading; can include fields',
    text: 'Paragraphs with formatting and fields',
    image: 'Company logo or an uploaded image',
    divider: 'A horizontal line',
    spacer: 'Empty vertical space',
    pageBreak: 'Start a new page',
    field: 'One field with its label',
    detailsList: 'Label / value rows of fields',
    address: 'Billing or shipping address',
    lineItems: 'The record’s items table',
    totals: 'Subtotal, tax and grand total',
    amountInWords: 'Grand total in words',
    terms: 'Remarks, payment terms, T&C',
    customFields: 'Admin-defined fields with values',
    bankDetails: "Issuing company's bank account(s)",
    pageNumber: '"Page 1 of 3" (header / footer)',
    signature: 'Signature image and caption',
    code: 'QR code or barcode of the record’s fields',
    table: 'Your own table: fixed cells or a row per item',
    columns: 'Columns inside a column, each with its own blocks',
};

/** Palette groups; `null` = the module's own group, named after it ("Quotation", "Contract"). */
export const BLOCK_GROUPS: { label: string | null; types: BlockType[] }[] = [
    { label: 'Basic', types: ['title', 'text', 'table', 'columns', 'image', 'divider', 'spacer', 'pageBreak'] },
    { label: 'Record data', types: ['field', 'detailsList', 'address', 'customFields', 'code'] },
    { label: null, types: ['lineItems', 'totals', 'amountInWords', 'terms', 'bankDetails'] },
    { label: 'Page', types: ['pageNumber', 'signature'] },
];
