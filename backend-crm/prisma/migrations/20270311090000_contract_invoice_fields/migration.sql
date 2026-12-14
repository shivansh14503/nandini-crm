-- One Invoice No / Invoice Date field on Opportunities and Contracts (Jira CRM-470; the user picked the opportunity's
-- name). A contract made from an opportunity copies them (CRM-464), so they are the same field: with one key the
-- Form Builder marks each "Also on" the other form.
--   contracts billNumber → invoiceNo   ("Bill Number" → "Invoice No")
--   contracts billDate   → invoiceDate ("Bill Date"   → "Invoice Date")
-- Labels change only where they still read the old default, so a label an admin already renamed stays.
-- Saved settings that name the fields (filters, scorecards, drawer layouts and pieces, field rules and other module
-- settings, export field sets, import mappings, reports, dashboards, workflow / approval / assignment / SLA rules, PDF
-- templates, their versions and saved items) are rewritten. Record history (audit log, record events) is kept as it was.
--
-- Safe to run again: guarded by the columns' existence and the old keys' presence.
--
-- Must sort after every earlier migration (latest on main: 20270310090000_mass_action_source).
BEGIN TRY

BEGIN TRAN;

-- ── Columns ──
IF COL_LENGTH(N'dbo.Contract', N'billNumber') IS NOT NULL AND COL_LENGTH(N'dbo.Contract', N'invoiceNo') IS NULL
    EXEC sp_rename N'dbo.Contract.billNumber', N'invoiceNo', N'COLUMN';
IF COL_LENGTH(N'dbo.Contract', N'billDate') IS NOT NULL AND COL_LENGTH(N'dbo.Contract', N'invoiceDate') IS NULL
    EXEC sp_rename N'dbo.Contract.billDate', N'invoiceDate', N'COLUMN';

-- ── Form field keys (+ labels still at their old default) ──
-- A server started on the new code before this migration seeds the new keys as fresh built-in rows: drop those, the
-- existing row (with the admin's settings) takes the name.
DELETE n
FROM [dbo].[FormFieldDefinition] n
WHERE n.[module] = N'contracts' AND n.[fieldKey] IN (N'invoiceNo', N'invoiceDate')
  AND EXISTS (
      SELECT 1 FROM [dbo].[FormFieldDefinition] o
      WHERE o.[module] = N'contracts' AND o.[fieldKey] = CASE n.[fieldKey] WHEN N'invoiceNo' THEN N'billNumber' ELSE N'billDate' END
  );

UPDATE [dbo].[FormFieldDefinition]
SET [fieldKey] = N'invoiceNo',
    [label] = CASE WHEN [label] = N'Bill Number' THEN N'Invoice No' ELSE [label] END,
    [updatedAt] = CURRENT_TIMESTAMP
WHERE [module] = N'contracts' AND [fieldKey] = N'billNumber';

UPDATE [dbo].[FormFieldDefinition]
SET [fieldKey] = N'invoiceDate',
    [label] = CASE WHEN [label] = N'Bill Date' THEN N'Invoice Date' ELSE [label] END,
    [updatedAt] = CURRENT_TIMESTAMP
WHERE [module] = N'contracts' AND [fieldKey] = N'billDate';

UPDATE [dbo].[ModuleScorecard] SET [fieldKey] = N'invoiceNo' WHERE [module] = N'contracts' AND [fieldKey] = N'billNumber';
UPDATE [dbo].[ModuleScorecard] SET [fieldKey] = N'invoiceDate' WHERE [module] = N'contracts' AND [fieldKey] = N'billDate';

-- ── Saved JSON that names the fields ──
-- `billNumber` / `billDate` are keys of contracts only (custom field keys are snake_case), so the quoted names
-- ("billNumber" and paths ending in ".billNumber", e.g. PDF "contract.billNumber") are rewritten wherever they appear.
DECLARE @targets TABLE ([tableName] SYSNAME, [columnName] SYSNAME);
INSERT INTO @targets VALUES
    (N'TableFilter', N'criteriaJson'),
    (N'ModuleSetting', N'valueJson'),
    (N'DrawerLayout', N'layoutJson'),
    (N'DrawerPiece', N'sectionJson'),
    (N'ExportFieldSet', N'fieldKeysJson'),
    (N'ImportMapping', N'mappingJson'),
    (N'Report', N'definitionJson'),
    (N'Dashboard', N'widgetsJson'),
    (N'WorkflowRule', N'triggerJson'),
    (N'WorkflowRule', N'conditionsJson'),
    (N'WorkflowRule', N'actionsJson'),
    (N'ApprovalProcess', N'conditionsJson'),
    (N'ApprovalProcess', N'stepsJson'),
    (N'AssignmentRule', N'conditionsJson'),
    (N'SlaPolicy', N'conditionsJson'),
    (N'PdfTemplate', N'documentJson'),
    (N'PdfTemplate', N'draftJson'),
    (N'PdfTemplateVersion', N'documentJson'),
    (N'PdfSavedItem', N'contentJson');

DECLARE @renames TABLE ([fromText] NVARCHAR(100), [toText] NVARCHAR(100));
INSERT INTO @renames VALUES
    (N'"billNumber"', N'"invoiceNo"'),
    (N'"billDate"', N'"invoiceDate"'),
    (N'.billNumber"', N'.invoiceNo"'),
    (N'.billDate"', N'.invoiceDate"');

DECLARE @tableName SYSNAME, @columnName SYSNAME, @fromText NVARCHAR(100), @toText NVARCHAR(100), @sql NVARCHAR(MAX);
DECLARE targets_cursor CURSOR LOCAL FAST_FORWARD FOR
    SELECT t.[tableName], t.[columnName], r.[fromText], r.[toText] FROM @targets t CROSS JOIN @renames r
    WHERE COL_LENGTH(N'dbo.' + t.[tableName], t.[columnName]) IS NOT NULL;
OPEN targets_cursor;
FETCH NEXT FROM targets_cursor INTO @tableName, @columnName, @fromText, @toText;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @sql = N'UPDATE [dbo].' + QUOTENAME(@tableName) + N' SET ' + QUOTENAME(@columnName) + N' = REPLACE(' + QUOTENAME(@columnName)
        + N', @fromText, @toText) WHERE ' + QUOTENAME(@columnName) + N' LIKE N''%'' + @fromText + N''%'';';
    EXEC sp_executesql @sql, N'@fromText NVARCHAR(100), @toText NVARCHAR(100)', @fromText = @fromText, @toText = @toText;
    FETCH NEXT FROM targets_cursor INTO @tableName, @columnName, @fromText, @toText;
END;
CLOSE targets_cursor;
DEALLOCATE targets_cursor;

-- A PDF template open in the builder must not save its old document back over the rewrite.
UPDATE [dbo].[PdfTemplate] SET [version] = [version] + 1
WHERE [documentJson] LIKE N'%contract.invoiceNo"%' OR [documentJson] LIKE N'%contract.invoiceDate"%'
   OR [draftJson] LIKE N'%contract.invoiceNo"%' OR [draftJson] LIKE N'%contract.invoiceDate"%';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
