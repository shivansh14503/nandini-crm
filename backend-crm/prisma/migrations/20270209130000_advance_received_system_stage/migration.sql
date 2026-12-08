BEGIN TRY

BEGIN TRAN;

-- Development Projects step 6 (Jira CRM-315): Sales Stage "Advance Received" (with PO and Closed Won) offers
-- "Create Development Project", so it becomes a system option (renamable, not removable), as in formConfig.defaults.ts.
DECLARE @stage NVARCHAR(50) = (SELECT [id] FROM [dbo].[DropdownCategory] WHERE [key] = N'opportunity_sales_stage');
IF @stage IS NOT NULL
BEGIN
    UPDATE [dbo].[DropdownOption]
    SET [isSystem] = 1, [updatedAt] = SYSUTCDATETIME()
    WHERE [categoryId] = @stage AND [value] = N'Advance Received' AND [isSystem] = 0;
END;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
