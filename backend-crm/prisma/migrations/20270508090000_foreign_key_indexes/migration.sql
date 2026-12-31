-- Indexes on the foreign key columns that had none (Jira CRM-754, performance audit of 2026-12-31).
--
-- An organization's Related panel lists the leads converted into it, and its Customers submodule (CRM-659) reads
-- "the organizations a lead with this Partner Company was converted into" by Lead.convertedOrganizationId. Without an
-- index SQL Server may read every lead once for each organization: with 20,000 organizations and 50,000 leads of
-- which none was converted yet, the panel failed after 15 s; with 15,000 of them converted it took 0.8 to 1.0 s. With
-- the index it takes 0.3 s either way.
--
--   Lead_convertedOrganizationId_idx             (convertedOrganizationId)
--   Lead_convertedContactId_idx                  (convertedContactId)       a contact's Related panel
--   Lead_convertedOpportunityId_idx              (convertedOpportunityId)   an opportunity's Related panel
--   Organization_parentOrganizationId_idx        (parentOrganizationId)     the organizations below a parent
--   FormFieldDefinition_dropdownCategoryId_idx   (dropdownCategoryId)       the fields that use a dropdown
--   SharedField_dropdownCategoryId_idx           (dropdownCategoryId)
--
-- Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270507090000_hand_over).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Lead_convertedOrganizationId_idx' AND [object_id] = OBJECT_ID(N'dbo.Lead'))
    CREATE NONCLUSTERED INDEX [Lead_convertedOrganizationId_idx] ON [dbo].[Lead]([convertedOrganizationId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Lead_convertedContactId_idx' AND [object_id] = OBJECT_ID(N'dbo.Lead'))
    CREATE NONCLUSTERED INDEX [Lead_convertedContactId_idx] ON [dbo].[Lead]([convertedContactId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Lead_convertedOpportunityId_idx' AND [object_id] = OBJECT_ID(N'dbo.Lead'))
    CREATE NONCLUSTERED INDEX [Lead_convertedOpportunityId_idx] ON [dbo].[Lead]([convertedOpportunityId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Organization_parentOrganizationId_idx' AND [object_id] = OBJECT_ID(N'dbo.Organization'))
    CREATE NONCLUSTERED INDEX [Organization_parentOrganizationId_idx] ON [dbo].[Organization]([parentOrganizationId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'FormFieldDefinition_dropdownCategoryId_idx' AND [object_id] = OBJECT_ID(N'dbo.FormFieldDefinition'))
    CREATE NONCLUSTERED INDEX [FormFieldDefinition_dropdownCategoryId_idx] ON [dbo].[FormFieldDefinition]([dropdownCategoryId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'SharedField_dropdownCategoryId_idx' AND [object_id] = OBJECT_ID(N'dbo.SharedField'))
    CREATE NONCLUSTERED INDEX [SharedField_dropdownCategoryId_idx] ON [dbo].[SharedField]([dropdownCategoryId]);
