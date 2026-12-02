-- Quotation Title and Opportunity (title) leave quotations (Jira CRM-105), as Opportunity Title already left
-- opportunities. The link to the opportunity stays on [opportunityId].
--  • [quotationTitle] and [opportunity] become nullable. Saved values are kept; new quotations leave them NULL.
--  • Form Builder: the built-in Quotation Title and Opportunity rows go (start-up seeding no longer creates them).
--
-- Must sort after every earlier migration (latest on main: 20270111090000_mass_actions).
BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[Quotation] ALTER COLUMN [quotationTitle] NVARCHAR(200) NULL;
ALTER TABLE [dbo].[Quotation] ALTER COLUMN [opportunity] NVARCHAR(200) NULL;

DELETE FROM [dbo].[FormFieldDefinition]
WHERE [module] = N'quotations' AND [isSystem] = 1 AND [fieldKey] IN (N'quotationTitle', N'opportunity');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
