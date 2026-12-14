-- Admin › Roles "Bulk action" right per module (Jira CRM-490): Yes / No for the list's Bulk action menu (bulk update,
-- Mark as Active / Inactive, Delete Selected, undo of one's own bulk run). So nobody loses a bulk action they had,
-- every role gets Bulk action = Yes ('all') on each module where it may Edit or Delete (any level); elsewhere it stays
-- missing, which reads as No. Super Admin always has full access in code. Documents have no Bulk action.
-- Roles that don't hold a module's entry yet are left as they are (JSON_MODIFY in lax mode changes nothing then).
-- One transaction that rolls back on error.
--
-- Must sort after every earlier migration (latest on main: 20270314090000_product_contract_title).
BEGIN TRY

BEGIN TRAN;

DECLARE @modules TABLE ([module] NVARCHAR(50) NOT NULL);
INSERT INTO @modules ([module]) VALUES
    (N'leads'), (N'contacts'), (N'organizations'), (N'opportunities'), (N'quotations'), (N'contracts'),
    (N'tickets'), (N'development-projects'), (N'referrals'), (N'activities'), (N'products');

DECLARE @module NVARCHAR(50);
DECLARE @path NVARCHAR(100);
DECLARE module_cursor CURSOR LOCAL FAST_FORWARD FOR SELECT [module] FROM @modules;
OPEN module_cursor;
FETCH NEXT FROM module_cursor INTO @module;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @path = N'$."' + @module + N'"';

    UPDATE [dbo].[Roles]
    SET [permissionsJson] = JSON_MODIFY([permissionsJson], @path + N'.bulk', N'all'),
        [updatedAt] = SYSUTCDATETIME()
    WHERE ISJSON([permissionsJson]) = 1
      AND JSON_QUERY([permissionsJson], @path) IS NOT NULL
      AND (ISNULL(JSON_VALUE([permissionsJson], @path + N'.edit'), N'none') <> N'none'
           OR ISNULL(JSON_VALUE([permissionsJson], @path + N'.delete'), N'none') <> N'none');

    FETCH NEXT FROM module_cursor INTO @module;
END;
CLOSE module_cursor;
DEALLOCATE module_cursor;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
