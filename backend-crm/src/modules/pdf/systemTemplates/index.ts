import type { PdfModule } from '../pdf.types.js';
import { classicTemplate } from './classic.js';
import { compactTemplate } from './compact.js';
import { contractTemplate } from './contract.js';
import { modernTemplate } from './modern.js';
import { RECORD_TEMPLATES } from './records.js';
import { STARTER_TEMPLATES, type StarterTemplate } from './starters.js';
import type { SystemTemplate } from './types.js';

export type { SystemTemplate } from './types.js';
export { STARTER_TEMPLATES, type StarterTemplate } from './starters.js';

export const SYSTEM_TEMPLATES: readonly SystemTemplate[] = [classicTemplate, modernTemplate, compactTemplate, contractTemplate, ...RECORD_TEMPLATES];

export const systemTemplatesFor = (module: PdfModule): SystemTemplate[] => SYSTEM_TEMPLATES.filter((t) => t.module === module);

export const startersFor = (module: PdfModule): StarterTemplate[] => STARTER_TEMPLATES.filter((t) => t.module === module);
