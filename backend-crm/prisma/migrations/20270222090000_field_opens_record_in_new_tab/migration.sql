-- Form Builder switch "Open linked record in a new tab" (Jira CRM-380): a field that links to another record (an
-- opportunity's Organization name, a ticket's Contact…) can open that record's page in a new tab when clicked. Off by
-- default; on for the Opportunities Organization name, which the ticket asks for.
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[FormFieldDefinition] ADD [opensRecordInNewTab] BIT NOT NULL CONSTRAINT [FormFieldDefinition_opensRecordInNewTab_df] DEFAULT 0;

-- EXEC: the new column only exists for statements compiled after the ALTER above.
EXEC(N'UPDATE [dbo].[FormFieldDefinition] SET [opensRecordInNewTab] = 1 WHERE [module] = N''opportunities'' AND [fieldKey] = N''organizationName'';');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
