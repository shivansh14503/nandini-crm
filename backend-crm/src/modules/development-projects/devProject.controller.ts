import { createCrudController } from '../shared/crud.js';
import { devProjectService } from './devProject.service.js';

export const devProjectController = createCrudController(devProjectService, { singular: 'Development project', plural: 'development projects' });
