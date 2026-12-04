-- Quotations: Product Category is editable on every quotation form and the line items follow it, as on opportunities
-- (Jira CRM-253). The Form Builder field becomes required by default, like the opportunity's (an admin may still make
-- it optional or hide it). Only rows still at the old default (built-in, not required) change. Quotations
-- themselves are not touched. Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270118090000_quotation_revisions).
BEGIN TRY

BEGIN TRAN;

UPDATE [dbo].[FormFieldDefinition]
SET [isRequired] = 1, [updatedAt] = SYSUTCDATETIME()
WHERE [module] = N'quotations'
  AND [fieldKey] = N'productCategory'
  AND [isSystem] = 1
  AND [isRequired] = 0;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
