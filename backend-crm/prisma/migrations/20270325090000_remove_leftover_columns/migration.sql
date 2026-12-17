-- Leftover columns go (Jira CRM-586). Each is on no form and in no Form Builder, and nothing in the app writes it:
--   Opportunity: opportunityName (its form field went in 20270103090000_revert_quotation_overview_cleanup)
--   Quotation: quotationTitle, opportunity (retired by CRM-105, 20270112090000_retire_quotation_title)
--   Lead: primaryLatitude, otherLongitude; Organization: billingLatitude, shippingLongitude (half of a coordinate pair
--   from the first schema, never on a form)
-- A record that still holds a value in one of them first gets an UPDATE entry in its audit log (from the value to
-- empty, by `system`), so the value stays readable in the record's Audit tab. Undo skips those fields: they no longer
-- exist.
--
-- The Opportunity search index trigger (Opportunity_searchGrams, last redefined in 20270324090000) indexed
-- opportunityName: it is redefined without it and the opportunities are indexed again.
--
-- Must sort after every earlier migration (latest on main: 20270324090000_search_grams_more_fields).
BEGIN TRY

BEGIN TRAN;

DECLARE @requestId NVARCHAR(50) = N'migration:20270325090000';
DECLARE @reason NVARCHAR(200) = N'Retired field removed from the database (CRM-586)';

-- ── Audit entries for the values still held ──

-- `{ "<key>": { "from": <value>, "to": null }, … , "reason": "…" }` and `|key|key|` for each table's filled columns.
INSERT INTO [dbo].[AuditLog] ([category], [action], [module], [entityType], [entityId], [entityCode], [entityLabel], [changedFields], [changesJson], [changedBy], [source], [requestId])
SELECT N'DATA', N'UPDATE', N'opportunities', N'Opportunity', [o].[id], [o].[opportunityCode], LEFT([o].[organizationName], 200),
    N'|opportunityName|',
    CONCAT(N'{"opportunityName":{"from":"', STRING_ESCAPE([o].[opportunityName], 'json'), N'","to":null},"reason":"', STRING_ESCAPE(@reason, 'json'), N'"}'),
    N'system', N'JOB', @requestId
FROM [dbo].[Opportunity] AS [o]
WHERE NULLIF(LTRIM(RTRIM([o].[opportunityName])), N'') IS NOT NULL;

INSERT INTO [dbo].[AuditLog] ([category], [action], [module], [entityType], [entityId], [entityCode], [entityLabel], [changedFields], [changesJson], [changedBy], [source], [requestId])
SELECT N'DATA', N'UPDATE', N'quotations', N'Quotation', [q].[id], [q].[quotationCode], LEFT([q].[organizationName], 200),
    CONCAT(N'|', [t].[k1], [t].[k2]),
    CONCAT(N'{', [t].[j1], CASE WHEN [t].[j1] <> N'' AND [t].[j2] <> N'' THEN N',' ELSE N'' END, [t].[j2], N',"reason":"', STRING_ESCAPE(@reason, 'json'), N'"}'),
    N'system', N'JOB', @requestId
FROM [dbo].[Quotation] AS [q]
CROSS APPLY (SELECT
    CASE WHEN [v].[title] IS NOT NULL THEN N'quotationTitle|' ELSE N'' END AS [k1],
    CASE WHEN [v].[opp] IS NOT NULL THEN N'opportunity|' ELSE N'' END AS [k2],
    CASE WHEN [v].[title] IS NOT NULL THEN CONCAT(N'"quotationTitle":{"from":"', STRING_ESCAPE([v].[title], 'json'), N'","to":null}') ELSE N'' END AS [j1],
    CASE WHEN [v].[opp] IS NOT NULL THEN CONCAT(N'"opportunity":{"from":"', STRING_ESCAPE([v].[opp], 'json'), N'","to":null}') ELSE N'' END AS [j2]
    FROM (SELECT NULLIF(LTRIM(RTRIM([q].[quotationTitle])), N'') AS [title], NULLIF(LTRIM(RTRIM([q].[opportunity])), N'') AS [opp]) AS [v]) AS [t]
WHERE [t].[k1] <> N'' OR [t].[k2] <> N'';

INSERT INTO [dbo].[AuditLog] ([category], [action], [module], [entityType], [entityId], [entityCode], [entityLabel], [changedFields], [changesJson], [changedBy], [source], [requestId])
SELECT N'DATA', N'UPDATE', N'leads', N'Lead', [l].[id], [l].[leadCode], LEFT([l].[name], 200),
    CONCAT(N'|', [t].[k1], [t].[k2]),
    CONCAT(N'{', [t].[j1], CASE WHEN [t].[j1] <> N'' AND [t].[j2] <> N'' THEN N',' ELSE N'' END, [t].[j2], N',"reason":"', STRING_ESCAPE(@reason, 'json'), N'"}'),
    N'system', N'JOB', @requestId
FROM [dbo].[Lead] AS [l]
CROSS APPLY (SELECT
    CASE WHEN [v].[a] IS NOT NULL THEN N'primaryLatitude|' ELSE N'' END AS [k1],
    CASE WHEN [v].[b] IS NOT NULL THEN N'otherLongitude|' ELSE N'' END AS [k2],
    CASE WHEN [v].[a] IS NOT NULL THEN CONCAT(N'"primaryLatitude":{"from":"', STRING_ESCAPE([v].[a], 'json'), N'","to":null}') ELSE N'' END AS [j1],
    CASE WHEN [v].[b] IS NOT NULL THEN CONCAT(N'"otherLongitude":{"from":"', STRING_ESCAPE([v].[b], 'json'), N'","to":null}') ELSE N'' END AS [j2]
    FROM (SELECT NULLIF(LTRIM(RTRIM([l].[primaryLatitude])), N'') AS [a], NULLIF(LTRIM(RTRIM([l].[otherLongitude])), N'') AS [b]) AS [v]) AS [t]
WHERE [t].[k1] <> N'' OR [t].[k2] <> N'';

INSERT INTO [dbo].[AuditLog] ([category], [action], [module], [entityType], [entityId], [entityCode], [entityLabel], [changedFields], [changesJson], [changedBy], [source], [requestId])
SELECT N'DATA', N'UPDATE', N'organizations', N'Organization', [g].[id], [g].[accountCode], LEFT([g].[organizationName], 200),
    CONCAT(N'|', [t].[k1], [t].[k2]),
    CONCAT(N'{', [t].[j1], CASE WHEN [t].[j1] <> N'' AND [t].[j2] <> N'' THEN N',' ELSE N'' END, [t].[j2], N',"reason":"', STRING_ESCAPE(@reason, 'json'), N'"}'),
    N'system', N'JOB', @requestId
FROM [dbo].[Organization] AS [g]
CROSS APPLY (SELECT
    CASE WHEN [v].[a] IS NOT NULL THEN N'billingLatitude|' ELSE N'' END AS [k1],
    CASE WHEN [v].[b] IS NOT NULL THEN N'shippingLongitude|' ELSE N'' END AS [k2],
    CASE WHEN [v].[a] IS NOT NULL THEN CONCAT(N'"billingLatitude":{"from":"', STRING_ESCAPE([v].[a], 'json'), N'","to":null}') ELSE N'' END AS [j1],
    CASE WHEN [v].[b] IS NOT NULL THEN CONCAT(N'"shippingLongitude":{"from":"', STRING_ESCAPE([v].[b], 'json'), N'","to":null}') ELSE N'' END AS [j2]
    FROM (SELECT NULLIF(LTRIM(RTRIM([g].[billingLatitude])), N'') AS [a], NULLIF(LTRIM(RTRIM([g].[shippingLongitude])), N'') AS [b]) AS [v]) AS [t]
WHERE [t].[k1] <> N'' OR [t].[k2] <> N'';

-- ── Search index: Opportunity without opportunityName ──

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Opportunity_searchGrams] ON [dbo].[Opportunity]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([organizationName]) OR UPDATE([contact]) OR UPDATE([contactEmail]) OR UPDATE([invoiceNo]) OR UPDATE([opportunityCode]) OR UPDATE([referredBy]) OR UPDATE([partnerCompany]) OR UPDATE([leadGivenBy]) OR UPDATE([panNumber]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Opportunity'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Opportunity'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[organizationName]), ([i].[contact]), ([i].[contactEmail]), ([i].[invoiceNo]), ([i].[opportunityCode]), ([i].[referredBy]), ([i].[partnerCompany]), ([i].[leadGivenBy]), ([i].[panNumber])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

-- ── Drop the columns (any default constraint first) ──

DECLARE @drops TABLE ([tbl] SYSNAME, [col] SYSNAME);
INSERT INTO @drops VALUES
    (N'Opportunity', N'opportunityName'),
    (N'Quotation', N'quotationTitle'),
    (N'Quotation', N'opportunity'),
    (N'Lead', N'primaryLatitude'),
    (N'Lead', N'otherLongitude'),
    (N'Organization', N'billingLatitude'),
    (N'Organization', N'shippingLongitude');

DECLARE @sql NVARCHAR(MAX) = N'';
SELECT @sql += N'ALTER TABLE [dbo].' + QUOTENAME([d].[tbl]) + N' DROP CONSTRAINT ' + QUOTENAME([dc].[name]) + N';'
FROM @drops AS [d]
JOIN sys.columns AS [c] ON [c].[object_id] = OBJECT_ID(N'dbo.' + [d].[tbl]) AND [c].[name] = [d].[col]
JOIN sys.default_constraints AS [dc] ON [dc].[object_id] = [c].[default_object_id];
SELECT @sql += N'ALTER TABLE [dbo].' + QUOTENAME([d].[tbl]) + N' DROP COLUMN ' + QUOTENAME([d].[col]) + N';'
FROM @drops AS [d]
WHERE COL_LENGTH(N'dbo.' + [d].[tbl], [d].[col]) IS NOT NULL;
EXEC sp_executesql @sql;

-- Index every existing record of this table again (from scratch, so a re-run can't leave stale rows).
DELETE FROM [dbo].[SearchGram] WHERE [entity] = N'Opportunity' AND [source] = N'';
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Opportunity', [t].[id], N'', [s].[gram]
FROM [dbo].[Opportunity] AS [t] CROSS APPLY (VALUES ([t].[organizationName]), ([t].[contact]), ([t].[contactEmail]), ([t].[invoiceNo]), ([t].[opportunityCode]), ([t].[referredBy]), ([t].[partnerCompany]), ([t].[leadGivenBy]), ([t].[panNumber])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
