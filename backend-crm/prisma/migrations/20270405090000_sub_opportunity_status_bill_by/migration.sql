-- Sub-opportunities (Jira CRM-611):
--  • CRM-619: Status Draft / Invoiced becomes In Process / Closed Won (Cancelled stays); invoicedAt / invoicedBy become
--    closedWonAt / closedWonBy. Saved reports on sub-opportunities follow: their status values and the two field keys.
--  • CRM-614: each line says how it bills its parent line (billBy: quantity, or amount for a Service product). Lines
--    saved so far were all split by quantity.
--  • The Product Type dropdown's Service option becomes a system option (it decides the split), so admins can't remove
--    or rename it.
--
-- Must sort after every earlier migration (latest on main: 20270404090000_user_mailbox).
BEGIN TRY

BEGIN TRAN;

-- CRM-619: status values and the Closed Won columns.
UPDATE [dbo].[SubOpportunity] SET [status] = N'In Process' WHERE [status] = N'Draft';
UPDATE [dbo].[SubOpportunity] SET [status] = N'Closed Won' WHERE [status] = N'Invoiced';

ALTER TABLE [dbo].[SubOpportunity] DROP CONSTRAINT [SubOpportunity_status_df];
ALTER TABLE [dbo].[SubOpportunity] ADD CONSTRAINT [SubOpportunity_status_df] DEFAULT N'In Process' FOR [status];

EXEC sp_rename N'dbo.SubOpportunity.invoicedAt', N'closedWonAt', N'COLUMN';
EXEC sp_rename N'dbo.SubOpportunity.invoicedBy', N'closedWonBy', N'COLUMN';

-- Saved reports read the new field keys (only sub-opportunities ever had them) and, on sub-opportunities, the new
-- status values in their conditions and groupings.
UPDATE [dbo].[Report]
SET [definitionJson] = REPLACE(REPLACE([definitionJson], N'"invoicedAt"', N'"closedWonAt"'), N'"invoicedBy"', N'"closedWonBy"')
WHERE [definitionJson] LIKE N'%"invoicedAt"%' OR [definitionJson] LIKE N'%"invoicedBy"%';

UPDATE [dbo].[Report]
SET [definitionJson] = REPLACE(REPLACE([definitionJson], N'"Draft"', N'"In Process"'), N'"Invoiced"', N'"Closed Won"')
WHERE [module] = N'sub-opportunities';

-- CRM-614: how each line bills its parent line.
ALTER TABLE [dbo].[SubOpportunityLineItem] ADD [billBy] NVARCHAR(10) NOT NULL CONSTRAINT [SubOpportunityLineItem_billBy_df] DEFAULT N'quantity';

-- The Product Type's Service option: present, active and a system option.
DECLARE @type NVARCHAR(50) = (SELECT [id] FROM [dbo].[DropdownCategory] WHERE [key] = N'product_type');
IF @type IS NOT NULL
BEGIN
    INSERT INTO [dbo].[DropdownOption] ([id], [categoryId], [value], [label], [metaJson], [sortOrder], [isActive], [isSystem], [isDefault], [createdAt], [updatedAt])
    SELECT CONVERT(NVARCHAR(50), NEWID()), @type, N'Service', N'Service', NULL, ISNULL((SELECT MAX([sortOrder]) FROM [dbo].[DropdownOption] WHERE [categoryId] = @type), 0) + 10, 1, 1, 0, SYSUTCDATETIME(), SYSUTCDATETIME()
    WHERE NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] WHERE [categoryId] = @type AND [value] = N'Service');

    UPDATE [dbo].[DropdownOption]
    SET [isSystem] = 1, [isActive] = 1, [updatedAt] = SYSUTCDATETIME()
    WHERE [categoryId] = @type AND [value] = N'Service';

    UPDATE [dbo].[DropdownCategory] SET [deletedAt] = NULL, [updatedAt] = SYSUTCDATETIME() WHERE [id] = @type;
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
