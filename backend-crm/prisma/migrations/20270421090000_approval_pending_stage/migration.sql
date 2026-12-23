-- CRM-682: a Closed Won opportunity that is sent for approval waits at the Sales Stage "Approval Pending".
--  • ApprovalRequest.returnStage: the stage it goes back to unless the request is approved.
--  • "Approval Pending" becomes a system option of the Sales Stage dropdown (added when it isn't there yet).
-- Requests already waiting move no stage (returnStage stays NULL).
BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[ApprovalRequest] ADD [returnStage] NVARCHAR(50) NULL;

DECLARE @stage NVARCHAR(50) = (SELECT [id] FROM [dbo].[DropdownCategory] WHERE [key] = N'opportunity_sales_stage');
IF @stage IS NOT NULL
BEGIN
    INSERT INTO [dbo].[DropdownOption] ([id], [categoryId], [value], [label], [metaJson], [sortOrder], [isActive], [isSystem], [isDefault], [createdAt], [updatedAt])
    SELECT CONVERT(NVARCHAR(50), NEWID()), @stage, N'Approval Pending', N'Approval Pending', NULL, ISNULL((SELECT MAX([sortOrder]) FROM [dbo].[DropdownOption] WHERE [categoryId] = @stage), 0) + 10, 1, 1, 0, SYSUTCDATETIME(), SYSUTCDATETIME()
    WHERE NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] WHERE [categoryId] = @stage AND [value] = N'Approval Pending');

    UPDATE [dbo].[DropdownOption]
    SET [isSystem] = 1, [isActive] = 1, [updatedAt] = SYSUTCDATETIME()
    WHERE [categoryId] = @stage AND [value] = N'Approval Pending' AND ([isSystem] = 0 OR [isActive] = 0);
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
