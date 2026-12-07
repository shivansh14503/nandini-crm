-- Other Ref. and Remarks leave the quotation form (Jira CRM-285, CRM-103 again after #152 was reverted).
--  • Form Builder: the built-in quotation Other Ref. and Remarks rows go (start-up seeding no longer creates them).
--  • The [otherRef] and [remarks] columns and their values are kept: older quotations still show and print them.
--
-- Must sort after every earlier migration (latest on main: 20270130090000_connectors).
BEGIN TRY

BEGIN TRAN;

DELETE FROM [dbo].[FormFieldDefinition]
WHERE [module] = N'quotations' AND [isSystem] = 1 AND [fieldKey] IN (N'otherRef', N'remarks');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
