-- Custom field values side table (code review P2, Jira CRM-524). Custom field values live in each record's
-- customDataJson text; a list filter or sort on one parsed that JSON on every row (OPENJSON). CustomFieldValue keeps an
-- indexed copy: one row per custom key of a record (seq -1: the key's value exactly as OPENJSON reads it) and, for a
-- list (a multi-select) or an object, one row per element (seq 0, 1, …). valueKey is the trimmed value's first 400
-- characters, indexed with (entity, fieldKey), so "is one of" and "is" filters seek the index.
--
-- The copy is written by an AFTER INSERT / UPDATE / DELETE trigger on each of the 11 tables, in the same transaction
-- as the record write, whatever writes it (forms, imports, bulk updates, merges, renames, raw SQL). An update that
-- doesn't set customDataJson skips it. customDataJson stays the source the forms and APIs read. Existing records are
-- copied at the end. dbo.customFieldValueRows(@json) is the one place the rows are worked out.
--
-- The table has no computed column or filtered index, so writes need no particular SET options (a script run from
-- sqlcmd with QUOTED_IDENTIFIER OFF still works).
--
-- Safe to run again: guarded by the table's existence; the function and triggers are CREATE OR ALTER, and the copy is
-- rebuilt from scratch.
--
-- Must sort after every earlier migration (latest on main: 20270317090000_recent_views).
BEGIN TRY

BEGIN TRAN;

IF OBJECT_ID(N'dbo.CustomFieldValue', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[CustomFieldValue] (
        [entity] NVARCHAR(40) NOT NULL,
        [recordId] NVARCHAR(50) NOT NULL,
        [fieldKey] NVARCHAR(80) NOT NULL,
        [seq] INT NOT NULL,
        [jsonType] TINYINT NOT NULL,
        [value] NVARCHAR(MAX) NULL,
        [valueKey] NVARCHAR(400) NULL,
        CONSTRAINT [CustomFieldValue_pkey] PRIMARY KEY CLUSTERED ([entity], [recordId], [fieldKey], [seq])
    );
    CREATE NONCLUSTERED INDEX [CustomFieldValue_entity_fieldKey_valueKey_idx] ON [dbo].[CustomFieldValue]([entity], [fieldKey], [valueKey]);
END;

EXEC(N'CREATE OR ALTER FUNCTION [dbo].[customFieldValueRows] (@json NVARCHAR(MAX))
RETURNS TABLE
AS RETURN
    WITH [k] AS (
        SELECT [key], [value], [type], ROW_NUMBER() OVER (PARTITION BY [key] ORDER BY (SELECT NULL)) AS [n]
        FROM OPENJSON(CASE WHEN ISJSON(@json) = 1 THEN @json END)
        WHERE LEN([key]) BETWEEN 1 AND 80
    )
    SELECT [k].[key] AS [fieldKey], -1 AS [seq], CAST([k].[type] AS TINYINT) AS [jsonType], [k].[value] AS [value],
        CAST(LEFT(LTRIM(RTRIM([k].[value])), 400) AS NVARCHAR(400)) AS [valueKey]
    FROM [k]
    WHERE [k].[n] = 1
    UNION ALL
    SELECT [k].[key], CAST(ROW_NUMBER() OVER (PARTITION BY [k].[key] ORDER BY (SELECT NULL)) - 1 AS INT), CAST([c].[type] AS TINYINT),
        [c].[value], CAST(LEFT(LTRIM(RTRIM([c].[value])), 400) AS NVARCHAR(400))
    FROM [k] CROSS APPLY OPENJSON([k].[value]) AS [c]
    WHERE [k].[n] = 1 AND [k].[type] IN (4, 5);');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Organization_customFieldValues] ON [dbo].[Organization]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    -- An update that doesn''t write customDataJson leaves the copy as it is.
    IF EXISTS (SELECT 1 FROM inserted) AND NOT UPDATE([customDataJson]) AND NOT UPDATE([id]) RETURN;
    DELETE [v] FROM [dbo].[CustomFieldValue] AS [v]
    WHERE [v].[entity] = N''Organization'' AND [v].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
    SELECT N''Organization'', [i].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
    FROM inserted AS [i] CROSS APPLY [dbo].[customFieldValueRows]([i].[customDataJson]) AS [r];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Contact_customFieldValues] ON [dbo].[Contact]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    -- An update that doesn''t write customDataJson leaves the copy as it is.
    IF EXISTS (SELECT 1 FROM inserted) AND NOT UPDATE([customDataJson]) AND NOT UPDATE([id]) RETURN;
    DELETE [v] FROM [dbo].[CustomFieldValue] AS [v]
    WHERE [v].[entity] = N''Contact'' AND [v].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
    SELECT N''Contact'', [i].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
    FROM inserted AS [i] CROSS APPLY [dbo].[customFieldValueRows]([i].[customDataJson]) AS [r];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Referral_customFieldValues] ON [dbo].[Referral]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    -- An update that doesn''t write customDataJson leaves the copy as it is.
    IF EXISTS (SELECT 1 FROM inserted) AND NOT UPDATE([customDataJson]) AND NOT UPDATE([id]) RETURN;
    DELETE [v] FROM [dbo].[CustomFieldValue] AS [v]
    WHERE [v].[entity] = N''Referral'' AND [v].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
    SELECT N''Referral'', [i].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
    FROM inserted AS [i] CROSS APPLY [dbo].[customFieldValueRows]([i].[customDataJson]) AS [r];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Lead_customFieldValues] ON [dbo].[Lead]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    -- An update that doesn''t write customDataJson leaves the copy as it is.
    IF EXISTS (SELECT 1 FROM inserted) AND NOT UPDATE([customDataJson]) AND NOT UPDATE([id]) RETURN;
    DELETE [v] FROM [dbo].[CustomFieldValue] AS [v]
    WHERE [v].[entity] = N''Lead'' AND [v].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
    SELECT N''Lead'', [i].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
    FROM inserted AS [i] CROSS APPLY [dbo].[customFieldValueRows]([i].[customDataJson]) AS [r];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Product_customFieldValues] ON [dbo].[Product]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    -- An update that doesn''t write customDataJson leaves the copy as it is.
    IF EXISTS (SELECT 1 FROM inserted) AND NOT UPDATE([customDataJson]) AND NOT UPDATE([id]) RETURN;
    DELETE [v] FROM [dbo].[CustomFieldValue] AS [v]
    WHERE [v].[entity] = N''Product'' AND [v].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
    SELECT N''Product'', [i].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
    FROM inserted AS [i] CROSS APPLY [dbo].[customFieldValueRows]([i].[customDataJson]) AS [r];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Opportunity_customFieldValues] ON [dbo].[Opportunity]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    -- An update that doesn''t write customDataJson leaves the copy as it is.
    IF EXISTS (SELECT 1 FROM inserted) AND NOT UPDATE([customDataJson]) AND NOT UPDATE([id]) RETURN;
    DELETE [v] FROM [dbo].[CustomFieldValue] AS [v]
    WHERE [v].[entity] = N''Opportunity'' AND [v].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
    SELECT N''Opportunity'', [i].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
    FROM inserted AS [i] CROSS APPLY [dbo].[customFieldValueRows]([i].[customDataJson]) AS [r];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Quotation_customFieldValues] ON [dbo].[Quotation]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    -- An update that doesn''t write customDataJson leaves the copy as it is.
    IF EXISTS (SELECT 1 FROM inserted) AND NOT UPDATE([customDataJson]) AND NOT UPDATE([id]) RETURN;
    DELETE [v] FROM [dbo].[CustomFieldValue] AS [v]
    WHERE [v].[entity] = N''Quotation'' AND [v].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
    SELECT N''Quotation'', [i].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
    FROM inserted AS [i] CROSS APPLY [dbo].[customFieldValueRows]([i].[customDataJson]) AS [r];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Ticket_customFieldValues] ON [dbo].[Ticket]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    -- An update that doesn''t write customDataJson leaves the copy as it is.
    IF EXISTS (SELECT 1 FROM inserted) AND NOT UPDATE([customDataJson]) AND NOT UPDATE([id]) RETURN;
    DELETE [v] FROM [dbo].[CustomFieldValue] AS [v]
    WHERE [v].[entity] = N''Ticket'' AND [v].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
    SELECT N''Ticket'', [i].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
    FROM inserted AS [i] CROSS APPLY [dbo].[customFieldValueRows]([i].[customDataJson]) AS [r];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Contract_customFieldValues] ON [dbo].[Contract]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    -- An update that doesn''t write customDataJson leaves the copy as it is.
    IF EXISTS (SELECT 1 FROM inserted) AND NOT UPDATE([customDataJson]) AND NOT UPDATE([id]) RETURN;
    DELETE [v] FROM [dbo].[CustomFieldValue] AS [v]
    WHERE [v].[entity] = N''Contract'' AND [v].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
    SELECT N''Contract'', [i].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
    FROM inserted AS [i] CROSS APPLY [dbo].[customFieldValueRows]([i].[customDataJson]) AS [r];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[DevelopmentProject_customFieldValues] ON [dbo].[DevelopmentProject]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    -- An update that doesn''t write customDataJson leaves the copy as it is.
    IF EXISTS (SELECT 1 FROM inserted) AND NOT UPDATE([customDataJson]) AND NOT UPDATE([id]) RETURN;
    DELETE [v] FROM [dbo].[CustomFieldValue] AS [v]
    WHERE [v].[entity] = N''DevelopmentProject'' AND [v].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
    SELECT N''DevelopmentProject'', [i].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
    FROM inserted AS [i] CROSS APPLY [dbo].[customFieldValueRows]([i].[customDataJson]) AS [r];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Activity_customFieldValues] ON [dbo].[Activity]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    -- An update that doesn''t write customDataJson leaves the copy as it is.
    IF EXISTS (SELECT 1 FROM inserted) AND NOT UPDATE([customDataJson]) AND NOT UPDATE([id]) RETURN;
    DELETE [v] FROM [dbo].[CustomFieldValue] AS [v]
    WHERE [v].[entity] = N''Activity'' AND [v].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
    SELECT N''Activity'', [i].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
    FROM inserted AS [i] CROSS APPLY [dbo].[customFieldValueRows]([i].[customDataJson]) AS [r];
END;');

-- Copy every existing record (from scratch, so a re-run can't leave stale rows).
DELETE FROM [dbo].[CustomFieldValue];
INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
SELECT N'Organization', [t].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
FROM [dbo].[Organization] AS [t] CROSS APPLY [dbo].[customFieldValueRows]([t].[customDataJson]) AS [r];
INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
SELECT N'Contact', [t].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
FROM [dbo].[Contact] AS [t] CROSS APPLY [dbo].[customFieldValueRows]([t].[customDataJson]) AS [r];
INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
SELECT N'Referral', [t].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
FROM [dbo].[Referral] AS [t] CROSS APPLY [dbo].[customFieldValueRows]([t].[customDataJson]) AS [r];
INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
SELECT N'Lead', [t].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
FROM [dbo].[Lead] AS [t] CROSS APPLY [dbo].[customFieldValueRows]([t].[customDataJson]) AS [r];
INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
SELECT N'Product', [t].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
FROM [dbo].[Product] AS [t] CROSS APPLY [dbo].[customFieldValueRows]([t].[customDataJson]) AS [r];
INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
SELECT N'Opportunity', [t].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
FROM [dbo].[Opportunity] AS [t] CROSS APPLY [dbo].[customFieldValueRows]([t].[customDataJson]) AS [r];
INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
SELECT N'Quotation', [t].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
FROM [dbo].[Quotation] AS [t] CROSS APPLY [dbo].[customFieldValueRows]([t].[customDataJson]) AS [r];
INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
SELECT N'Ticket', [t].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
FROM [dbo].[Ticket] AS [t] CROSS APPLY [dbo].[customFieldValueRows]([t].[customDataJson]) AS [r];
INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
SELECT N'Contract', [t].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
FROM [dbo].[Contract] AS [t] CROSS APPLY [dbo].[customFieldValueRows]([t].[customDataJson]) AS [r];
INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
SELECT N'DevelopmentProject', [t].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
FROM [dbo].[DevelopmentProject] AS [t] CROSS APPLY [dbo].[customFieldValueRows]([t].[customDataJson]) AS [r];
INSERT INTO [dbo].[CustomFieldValue] ([entity], [recordId], [fieldKey], [seq], [jsonType], [value], [valueKey])
SELECT N'Activity', [t].[id], [r].[fieldKey], [r].[seq], [r].[jsonType], [r].[value], [r].[valueKey]
FROM [dbo].[Activity] AS [t] CROSS APPLY [dbo].[customFieldValueRows]([t].[customDataJson]) AS [r];

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
