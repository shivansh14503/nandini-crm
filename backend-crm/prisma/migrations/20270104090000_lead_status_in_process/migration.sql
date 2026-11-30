-- Lead Status gets an "In Process" option (Jira CRM-188): a new lead starts in New, and editing a lead still in New
-- moves it to In Process (lead.service.ts update). It is a system option, placed right after New. A lead_status
-- option an admin already named "In Process" (any case) is kept and made the system one instead of adding a second.
BEGIN TRY

BEGIN TRAN;

DECLARE @categoryId NVARCHAR(50) =
    (SELECT [id] FROM [dbo].[DropdownCategory] WHERE [key] = N'lead_status' AND [deletedAt] IS NULL);

IF @categoryId IS NOT NULL
BEGIN
    IF EXISTS (SELECT 1 FROM [dbo].[DropdownOption] WHERE [categoryId] = @categoryId AND LOWER([value]) = N'in process')
    BEGIN
        UPDATE [dbo].[DropdownOption]
        SET [isSystem] = 1, [isActive] = 1, [updatedAt] = CURRENT_TIMESTAMP
        WHERE [categoryId] = @categoryId AND LOWER([value]) = N'in process';
    END
    ELSE
    BEGIN
        DECLARE @newSort INT = ISNULL((SELECT MIN([sortOrder]) FROM [dbo].[DropdownOption] WHERE [categoryId] = @categoryId AND [value] = N'New'), 0);
        UPDATE [dbo].[DropdownOption]
        SET [sortOrder] = [sortOrder] + 10, [updatedAt] = CURRENT_TIMESTAMP
        WHERE [categoryId] = @categoryId AND [sortOrder] > @newSort;
        INSERT INTO [dbo].[DropdownOption] ([id], [categoryId], [value], [label], [sortOrder], [isActive], [isSystem], [isDefault], [createdAt], [updatedAt])
        VALUES (CONVERT(NVARCHAR(50), NEWID()), @categoryId, N'In Process', N'In Process', @newSort + 5, 1, 1, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
    END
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
