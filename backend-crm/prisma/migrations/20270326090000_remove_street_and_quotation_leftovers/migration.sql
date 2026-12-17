-- The last leftover columns go (Jira CRM-588, after CRM-586):
--   Organization: billingStreet, shippingStreet (a copy of billingAddress / shippingAddress, which the form, PDFs,
--   imports and quotations now read alone)
--   Quotation: status (Quote Stage replaced it), quotationSubject, notes (a copy of the opportunity's Remarks) and
--   termsAndConditions (the Terms & Condition description replaced it); no form shows them
-- Before the drop:
--   * a street held only in the old column is copied into the address, and old Terms text into an empty Terms &
--     Condition description (PDFs printed it from there), so nothing visible is lost;
--   * each record whose old columns held something the remaining columns don't gets one audit UPDATE entry (old value
--     to empty, copies from empty to the value, by `system`), as CRM-586 did. Not logged: a street or terms text equal
--     to what its replacement holds, and the `Draft` status every quotation was saved with (no form ever set it).
--
-- No search index trigger reads these columns. Must sort after every earlier migration (latest on main:
-- 20270325090000_remove_leftover_columns).
BEGIN TRY

BEGIN TRAN;

DECLARE @requestId NVARCHAR(50) = N'migration:20270326090000';
DECLARE @reason NVARCHAR(200) = N'Retired field removed from the database (CRM-588)';

-- ── Organizations: audit, then copy the street ──

INSERT INTO [dbo].[AuditLog] ([category], [action], [module], [entityType], [entityId], [entityCode], [entityLabel], [changedFields], [changesJson], [changedBy], [source], [requestId])
SELECT N'DATA', N'UPDATE', N'organizations', N'Organization', [g].[id], [g].[accountCode], LEFT([g].[organizationName], 200),
    CONCAT(N'|', CONCAT_WS(N'|', [t].[k1], [t].[k2], [t].[k3], [t].[k4]), N'|'),
    CONCAT(N'{', CONCAT_WS(N',', [t].[j1], [t].[j2], [t].[j3], [t].[j4]), N',"reason":"', STRING_ESCAPE(@reason, 'json'), N'"}'),
    N'system', N'JOB', @requestId
FROM [dbo].[Organization] AS [g]
CROSS APPLY (SELECT
    NULLIF(LTRIM(RTRIM([g].[billingStreet])), N'') AS [bs], NULLIF(LTRIM(RTRIM([g].[billingAddress])), N'') AS [ba],
    NULLIF(LTRIM(RTRIM([g].[shippingStreet])), N'') AS [ss], NULLIF(LTRIM(RTRIM([g].[shippingAddress])), N'') AS [sa]) AS [v]
CROSS APPLY (SELECT
    CASE WHEN [v].[bs] IS NOT NULL AND [v].[ba] IS NULL THEN N'billingAddress' END AS [k1],
    CASE WHEN [v].[bs] IS NOT NULL AND ([v].[ba] IS NULL OR [v].[ba] <> [v].[bs]) THEN N'billingStreet' END AS [k2],
    CASE WHEN [v].[ss] IS NOT NULL AND [v].[sa] IS NULL THEN N'shippingAddress' END AS [k3],
    CASE WHEN [v].[ss] IS NOT NULL AND ([v].[sa] IS NULL OR [v].[sa] <> [v].[ss]) THEN N'shippingStreet' END AS [k4],
    CASE WHEN [v].[bs] IS NOT NULL AND [v].[ba] IS NULL THEN CONCAT(N'"billingAddress":{"from":null,"to":"', STRING_ESCAPE([v].[bs], 'json'), N'"}') END AS [j1],
    CASE WHEN [v].[bs] IS NOT NULL AND ([v].[ba] IS NULL OR [v].[ba] <> [v].[bs]) THEN CONCAT(N'"billingStreet":{"from":"', STRING_ESCAPE([v].[bs], 'json'), N'","to":null}') END AS [j2],
    CASE WHEN [v].[ss] IS NOT NULL AND [v].[sa] IS NULL THEN CONCAT(N'"shippingAddress":{"from":null,"to":"', STRING_ESCAPE([v].[ss], 'json'), N'"}') END AS [j3],
    CASE WHEN [v].[ss] IS NOT NULL AND ([v].[sa] IS NULL OR [v].[sa] <> [v].[ss]) THEN CONCAT(N'"shippingStreet":{"from":"', STRING_ESCAPE([v].[ss], 'json'), N'","to":null}') END AS [j4]) AS [t]
WHERE COALESCE([t].[k1], [t].[k2], [t].[k3], [t].[k4]) IS NOT NULL;

UPDATE [dbo].[Organization] SET [billingAddress] = LTRIM(RTRIM([billingStreet]))
WHERE NULLIF(LTRIM(RTRIM([billingAddress])), N'') IS NULL AND NULLIF(LTRIM(RTRIM([billingStreet])), N'') IS NOT NULL;
UPDATE [dbo].[Organization] SET [shippingAddress] = LTRIM(RTRIM([shippingStreet]))
WHERE NULLIF(LTRIM(RTRIM([shippingAddress])), N'') IS NULL AND NULLIF(LTRIM(RTRIM([shippingStreet])), N'') IS NOT NULL;

-- ── Quotations: audit, then copy the old Terms text ──

INSERT INTO [dbo].[AuditLog] ([category], [action], [module], [entityType], [entityId], [entityCode], [entityLabel], [changedFields], [changesJson], [changedBy], [source], [requestId])
SELECT N'DATA', N'UPDATE', N'quotations', N'Quotation', [q].[id], [q].[quotationCode], LEFT([q].[organizationName], 200),
    CONCAT(N'|', CONCAT_WS(N'|', [t].[k1], [t].[k2], [t].[k3], [t].[k4], [t].[k5]), N'|'),
    CONCAT(N'{', CONCAT_WS(N',', [t].[j1], [t].[j2], [t].[j3], [t].[j4], [t].[j5]), N',"reason":"', STRING_ESCAPE(@reason, 'json'), N'"}'),
    N'system', N'JOB', @requestId
FROM [dbo].[Quotation] AS [q]
CROSS APPLY (SELECT
    NULLIF(NULLIF(LTRIM(RTRIM([q].[status])), N''), N'Draft') AS [st],
    NULLIF(LTRIM(RTRIM([q].[quotationSubject])), N'') AS [su],
    NULLIF(LTRIM(RTRIM([q].[notes])), N'') AS [no],
    NULLIF(LTRIM(RTRIM([q].[termsAndConditions])), N'') AS [tc],
    NULLIF(LTRIM(RTRIM([q].[termsAndConditionDescription])), N'') AS [td]) AS [v]
CROSS APPLY (SELECT
    CASE WHEN [v].[st] IS NOT NULL THEN N'status' END AS [k1],
    CASE WHEN [v].[su] IS NOT NULL THEN N'quotationSubject' END AS [k2],
    CASE WHEN [v].[no] IS NOT NULL THEN N'notes' END AS [k3],
    CASE WHEN [v].[tc] IS NOT NULL AND [v].[td] IS NULL THEN N'termsAndConditionDescription' END AS [k4],
    CASE WHEN [v].[tc] IS NOT NULL AND ([v].[td] IS NULL OR [v].[td] <> [v].[tc]) THEN N'termsAndConditions' END AS [k5],
    CASE WHEN [v].[st] IS NOT NULL THEN CONCAT(N'"status":{"from":"', STRING_ESCAPE([v].[st], 'json'), N'","to":null}') END AS [j1],
    CASE WHEN [v].[su] IS NOT NULL THEN CONCAT(N'"quotationSubject":{"from":"', STRING_ESCAPE([v].[su], 'json'), N'","to":null}') END AS [j2],
    CASE WHEN [v].[no] IS NOT NULL THEN CONCAT(N'"notes":{"from":"', STRING_ESCAPE([v].[no], 'json'), N'","to":null}') END AS [j3],
    CASE WHEN [v].[tc] IS NOT NULL AND [v].[td] IS NULL THEN CONCAT(N'"termsAndConditionDescription":{"from":null,"to":"', STRING_ESCAPE([v].[tc], 'json'), N'"}') END AS [j4],
    CASE WHEN [v].[tc] IS NOT NULL AND ([v].[td] IS NULL OR [v].[td] <> [v].[tc]) THEN CONCAT(N'"termsAndConditions":{"from":"', STRING_ESCAPE([v].[tc], 'json'), N'","to":null}') END AS [j5]) AS [t]
WHERE COALESCE([t].[k1], [t].[k2], [t].[k3], [t].[k4], [t].[k5]) IS NOT NULL;

UPDATE [dbo].[Quotation] SET [termsAndConditionDescription] = LTRIM(RTRIM([termsAndConditions]))
WHERE NULLIF(LTRIM(RTRIM([termsAndConditionDescription])), N'') IS NULL AND NULLIF(LTRIM(RTRIM([termsAndConditions])), N'') IS NOT NULL;

-- ── Drop the columns (any default constraint first) ──

DECLARE @drops TABLE ([tbl] SYSNAME, [col] SYSNAME);
INSERT INTO @drops VALUES
    (N'Organization', N'billingStreet'),
    (N'Organization', N'shippingStreet'),
    (N'Quotation', N'status'),
    (N'Quotation', N'quotationSubject'),
    (N'Quotation', N'notes'),
    (N'Quotation', N'termsAndConditions');

DECLARE @sql NVARCHAR(MAX) = N'';
SELECT @sql += N'ALTER TABLE [dbo].' + QUOTENAME([d].[tbl]) + N' DROP CONSTRAINT ' + QUOTENAME([dc].[name]) + N';'
FROM @drops AS [d]
JOIN sys.columns AS [c] ON [c].[object_id] = OBJECT_ID(N'dbo.' + [d].[tbl]) AND [c].[name] = [d].[col]
JOIN sys.default_constraints AS [dc] ON [dc].[object_id] = [c].[default_object_id];
SELECT @sql += N'ALTER TABLE [dbo].' + QUOTENAME([d].[tbl]) + N' DROP COLUMN ' + QUOTENAME([d].[col]) + N';'
FROM @drops AS [d]
WHERE COL_LENGTH(N'dbo.' + [d].[tbl], [d].[col]) IS NOT NULL;
EXEC sp_executesql @sql;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
