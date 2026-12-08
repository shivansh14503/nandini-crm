-- Remove the Partner Companies module (Jira CRM-304). The module (its own master of channel / referral partners and
-- their contacts, and the Ticket form's Partner Company tab) was taken out of the CRM. This drops its tables and
-- columns and every setting saved for it. The Lead / Opportunity / Convert Lead "Partner Company" field stays: it
-- picks an organization whose Customer Type is Partner and is not part of the module.
--
-- What is removed:
--   * Tables PartnerCompanyContact and PartnerCompany (their indexes and City foreign keys go with them).
--   * Ticket.partnerCompany / Ticket.partnerCompanyContact and the legacy hidden Organization.partnerCompaniesJson.
--   * Form Builder fields and dropdown lists of module 'partner-companies'; the ticket Partner Company /
--     Partner Company Contact fields (custom fields an admin put on that ticket tab move to the Overview tab).
--   * Its saved drawer layout and pieces, scorecard, list filters, export field sets, import mappings, import and
--     mass action history, assignment rules and runs, record files, PDF templates, document series, record events.
--   * Its duplicate rules and dismissals, its role permissions, and the 'partner-contacts' / 'partner-company'
--     submodules of every form's Submodules setting; the ticket drawer layout's Partner Company tab.
-- The Audit Log keeps its partner company entries (append-only ledger).
--
-- One transaction that rolls back on error; safe to run again.
-- Must sort after every earlier migration (latest on main: 20270207090000_remove_stage_settings).
BEGIN TRY

BEGIN TRAN;

-- Ticket form: built-in partner fields go; anything else on the Partner Company tab moves to Overview.
DELETE FROM [dbo].[FormFieldDefinition]
WHERE [module] = N'tickets' AND [fieldKey] IN (N'partnerCompany', N'partnerCompanyContact');

UPDATE [dbo].[FormFieldDefinition]
SET [tabKey] = N'overview', [updatedAt] = SYSUTCDATETIME()
WHERE [module] = N'tickets' AND [tabKey] = N'partner_company';

-- Form Builder fields of the module, then its own dropdown lists no other form uses (options cascade).
DELETE FROM [dbo].[FormFieldDefinition] WHERE [module] = N'partner-companies';

DELETE c FROM [dbo].[DropdownCategory] c
WHERE c.[module] = N'partner-companies'
  AND NOT EXISTS (SELECT 1 FROM [dbo].[FormFieldDefinition] f WHERE f.[dropdownCategoryId] = c.[id]);

UPDATE [dbo].[DropdownCategory] SET [module] = N'shared', [updatedAt] = SYSUTCDATETIME()
WHERE [module] = N'partner-companies';

-- Settings and history saved for the module.
DELETE FROM [dbo].[DrawerLayout] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[DrawerPiece] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[ModuleScorecard] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[ModuleSetting] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[TableFilter] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[ExportFieldSet] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[ImportMapping] WHERE [entity] = N'partner-companies';
DELETE FROM [dbo].[ImportRun] WHERE [entity] = N'partner-companies';
DELETE FROM [dbo].[MassAction] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[AssignmentRule] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[RuleRun] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[RecordFile] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[PdfSavedItem] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[PdfTemplate] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[DocumentSeries] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[LoggedEmailLink] WHERE [module] = N'partner-companies';
DELETE FROM [dbo].[RecordEvents] WHERE [entityType] = N'PartnerCompany';
DELETE FROM [dbo].[DuplicateDismissal] WHERE [module] = N'partnerCompanies';

-- Duplicate rules (company / data.duplicateRules) and role permissions lose their partnerCompanies entry.
UPDATE [dbo].[ModuleSetting]
SET [valueJson] = JSON_MODIFY([valueJson], N'$.modules.partnerCompanies', NULL), [updatedAt] = SYSUTCDATETIME()
WHERE [module] = N'company' AND [key] = N'data.duplicateRules'
  AND ISJSON([valueJson]) = 1 AND JSON_QUERY([valueJson], N'$.modules.partnerCompanies') IS NOT NULL;

UPDATE [dbo].[Roles]
SET [permissionsJson] = JSON_MODIFY([permissionsJson], N'$.partnerCompanies', NULL), [updatedAt] = SYSUTCDATETIME()
WHERE ISJSON([permissionsJson]) = 1 AND JSON_QUERY([permissionsJson], N'$.partnerCompanies') IS NOT NULL;

-- Submodules setting of every form: drop the two partner entries, keeping the admin's order.
UPDATE s
SET [valueJson] = ISNULL((
        SELECT e.[id], e.[shown]
        FROM OPENJSON(s.[valueJson]) o
        CROSS APPLY OPENJSON(o.[value]) WITH ([id] NVARCHAR(80) N'$.id', [shown] BIT N'$.shown') e
        WHERE e.[id] NOT IN (N'partner-contacts', N'partner-company')
        ORDER BY CAST(o.[key] AS INT)
        FOR JSON PATH
    ), N'[]'),
    [updatedAt] = SYSUTCDATETIME()
FROM [dbo].[ModuleSetting] s
WHERE s.[key] = N'submodules' AND ISJSON(s.[valueJson]) = 1
  AND EXISTS (
      SELECT 1 FROM OPENJSON(s.[valueJson]) o
      WHERE JSON_VALUE(o.[value], N'$.id') IN (N'partner-contacts', N'partner-company')
  );

-- Ticket drawer layout: its Partner Company tab.
UPDATE [dbo].[DrawerLayout]
SET [layoutJson] = JSON_MODIFY([layoutJson], N'$.tabs.partner_company', NULL), [updatedAt] = SYSUTCDATETIME()
WHERE [module] = N'tickets' AND ISJSON([layoutJson]) = 1 AND JSON_QUERY([layoutJson], N'$.tabs.partner_company') IS NOT NULL;

-- Columns and tables.
IF COL_LENGTH(N'dbo.Ticket', N'partnerCompanyContact') IS NOT NULL
    ALTER TABLE [dbo].[Ticket] DROP COLUMN [partnerCompanyContact];
IF COL_LENGTH(N'dbo.Ticket', N'partnerCompany') IS NOT NULL
    ALTER TABLE [dbo].[Ticket] DROP COLUMN [partnerCompany];
IF COL_LENGTH(N'dbo.Organization', N'partnerCompaniesJson') IS NOT NULL
    ALTER TABLE [dbo].[Organization] DROP COLUMN [partnerCompaniesJson];

DROP TABLE IF EXISTS [dbo].[PartnerCompanyContact];
DROP TABLE IF EXISTS [dbo].[PartnerCompany];

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
