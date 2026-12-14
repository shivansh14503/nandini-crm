-- Converted lead submodules (Jira CRM-493). A lead's record page lists the Organization, Contact and Opportunity its
-- conversion created or linked (CRM-386), and a contact's / opportunity's lists the converted lead behind it (new
-- built-in Leads submodule). A Form Builder › Submodules setting saved before then holds those entries as off (the
-- tab saves every submodule, extras off), which hid them: turn them on, keeping the admin's order and every other
-- entry as it is. Forms without a saved setting already show them (built-in list). One transaction that rolls back
-- on error.
--
-- Must sort after every earlier migration (latest on main: 20270315090000_role_bulk_action).
BEGIN TRY

BEGIN TRAN;

DECLARE @turnOn TABLE ([module] NVARCHAR(40) NOT NULL, [id] NVARCHAR(80) NOT NULL);
INSERT INTO @turnOn ([module], [id]) VALUES
    (N'leads', N'organizations'), (N'leads', N'contacts'), (N'leads', N'opportunities'),
    (N'contacts', N'leads'), (N'opportunities', N'leads');

UPDATE s
SET [valueJson] = ISNULL((
        SELECT e.[id],
               CAST(CASE WHEN EXISTS (SELECT 1 FROM @turnOn t WHERE t.[module] = s.[module] AND t.[id] = e.[id]) THEN 1 ELSE ISNULL(e.[shown], 1) END AS BIT) AS [shown]
        FROM OPENJSON(s.[valueJson]) o
        CROSS APPLY OPENJSON(o.[value]) WITH ([id] NVARCHAR(80) N'$.id', [shown] BIT N'$.shown') e
        ORDER BY CAST(o.[key] AS INT)
        FOR JSON PATH
    ), N'[]'),
    [version] = s.[version] + 1,
    [updatedAt] = SYSUTCDATETIME()
FROM [dbo].[ModuleSetting] s
WHERE s.[key] = N'submodules' AND s.[module] IN (N'leads', N'contacts', N'opportunities') AND ISJSON(s.[valueJson]) = 1
  AND EXISTS (
      SELECT 1 FROM OPENJSON(s.[valueJson]) o
      JOIN @turnOn t ON t.[module] = s.[module] AND t.[id] = JSON_VALUE(o.[value], N'$.id')
      WHERE ISNULL(JSON_VALUE(o.[value], N'$.shown'), N'true') = N'false'
  );

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
