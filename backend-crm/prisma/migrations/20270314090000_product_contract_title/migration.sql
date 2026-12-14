-- Product Contract Title (Jira CRM-466): the title a contract for the product takes, set while Contract Create = Yes.
-- The contract form's Contract Title dropdown lists these titles. Products already set to Contract Create = Yes start
-- with their product name (what that dropdown listed before), so the list keeps its entries until an admin edits them.
--
-- Safe to run again: guarded by the column's existence; the copy only fills empty titles.
--
-- Must sort after every earlier migration (latest on main: 20270313090000_shared_fields).
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.Product', N'contractTitle') IS NULL
    ALTER TABLE [dbo].[Product] ADD [contractTitle] NVARCHAR(100);

-- Dynamic SQL: the new column doesn't exist yet when this batch is compiled.
EXEC(N'UPDATE [dbo].[Product] SET [contractTitle] = LEFT(LTRIM(RTRIM([productName])), 100)
      WHERE [contractCreate] = N''Yes'' AND ([contractTitle] IS NULL OR LTRIM(RTRIM([contractTitle])) = N'''');');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
