-- Prepared For on quotations is an autocomplete of CRM users by name (Jira CRM-96): the Form Builder row becomes a
-- lookup like Assigned to and loses its (unused) dropdown list. Existing quotations keep their stored text.
BEGIN TRY

BEGIN TRAN;

UPDATE [dbo].[FormFieldDefinition]
SET [fieldType] = N'lookup', [dropdownCategoryId] = NULL, [updatedAt] = SYSUTCDATETIME()
WHERE [module] = N'quotations' AND [fieldKey] = N'preparedFor' AND [isSystem] = 1;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
