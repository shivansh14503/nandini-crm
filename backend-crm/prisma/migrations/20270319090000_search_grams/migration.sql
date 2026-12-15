-- Global search index (code review P1, Jira CRM-522). Search matches any part of names, emails, numbers and codes
-- (LIKE '%text%'), which no ordinary index can serve, so every search read the searched columns of 8 tables. SearchGram
-- holds every three-character piece (trigram) of those columns, lowercased: a record can contain a typed text only if
-- it has every trigram of it, so search first finds the few records that have them all (an index seek per trigram)
-- and then runs its usual LIKE test on those only. Results are the same; only the reading is faster. This is how
-- PostgreSQL's pg_trgm serves substring search.
--
-- Kept by triggers, in the same transaction as each write: on the 8 searched tables for their searched columns
-- (`source` ''), on EntityEmail for the emails of leads, organizations and contacts and on SubOpportunity for its
-- invoice number and code (`source` = that row's id). An update that doesn't touch a searched column skips it.
-- dbo.searchGrams(@text) is the one place the pieces are worked out; text with a character outside printable ASCII
-- gets a marker instead (NCHAR(1) x 3), and search always reads records with it.
--
-- Safe to run again: guarded by the table's existence; the function and triggers are CREATE OR ALTER, and the index
-- is rebuilt from scratch.
--
-- Must sort after every earlier migration (latest on main: 20270318090000_custom_field_values).
BEGIN TRY

BEGIN TRAN;

IF OBJECT_ID(N'dbo.SearchGram', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[SearchGram] (
        [entity] NVARCHAR(40) NOT NULL,
        [recordId] NVARCHAR(50) NOT NULL,
        [source] NVARCHAR(50) NOT NULL,
        [gram] NVARCHAR(3) COLLATE Latin1_General_BIN2 NOT NULL,
        CONSTRAINT [SearchGram_pkey] PRIMARY KEY CLUSTERED ([entity], [recordId], [source], [gram])
    );
    CREATE NONCLUSTERED INDEX [SearchGram_entity_gram_idx] ON [dbo].[SearchGram]([entity], [gram]);
END;

EXEC(N'CREATE OR ALTER FUNCTION [dbo].[searchGrams] (@text NVARCHAR(400))
RETURNS TABLE
AS RETURN
    WITH [d10] AS (SELECT [x] FROM (VALUES (0), (0), (0), (0), (0), (0), (0), (0), (0), (0)) AS [v]([x])),
    [n] AS (
        SELECT TOP (CASE WHEN DATALENGTH(@text) / 2 >= 3 THEN DATALENGTH(@text) / 2 - 2 ELSE 0 END)
            ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS [i]
        FROM [d10] AS [a] CROSS JOIN [d10] AS [b] CROSS JOIN [d10] AS [c]
    )
    -- Text with a character outside printable ASCII gets the marker only: the database''s collation may match it in
    -- ways three-letter pieces can''t follow (ß = ss, ignored soft hyphens), so search always reads it.
    SELECT NCHAR(1) + NCHAR(1) + NCHAR(1) AS [gram]
    WHERE @text COLLATE Latin1_General_BIN2 LIKE N''%[^ -~]%''
    UNION
    SELECT LOWER(SUBSTRING(@text, [n].[i], 3)) COLLATE Latin1_General_BIN2
    FROM [n]
    WHERE @text COLLATE Latin1_General_BIN2 NOT LIKE N''%[^ -~]%'';');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Lead_searchGrams] ON [dbo].[Lead]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([name]) OR UPDATE([organizationName]) OR UPDATE([tradeName]) OR UPDATE([mailingName]) OR UPDATE([gstNumber]) OR UPDATE([leadCode]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Lead'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Lead'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[name]), ([i].[organizationName]), ([i].[tradeName]), ([i].[mailingName]), ([i].[gstNumber]), ([i].[leadCode])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Opportunity_searchGrams] ON [dbo].[Opportunity]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([opportunityName]) OR UPDATE([organizationName]) OR UPDATE([contact]) OR UPDATE([contactEmail]) OR UPDATE([invoiceNo]) OR UPDATE([opportunityCode]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Opportunity'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Opportunity'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[opportunityName]), ([i].[organizationName]), ([i].[contact]), ([i].[contactEmail]), ([i].[invoiceNo]), ([i].[opportunityCode])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Quotation_searchGrams] ON [dbo].[Quotation]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([organizationName]) OR UPDATE([contact]) OR UPDATE([preparedFor]) OR UPDATE([contactEmail]) OR UPDATE([gstNumber]) OR UPDATE([quotationCode]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Quotation'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Quotation'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[organizationName]), ([i].[contact]), ([i].[preparedFor]), ([i].[contactEmail]), ([i].[gstNumber]), ([i].[quotationCode])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Organization_searchGrams] ON [dbo].[Organization]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([organizationName]) OR UPDATE([tradeName]) OR UPDATE([mailingName]) OR UPDATE([sapCodeTallyId]) OR UPDATE([billingCity]) OR UPDATE([gstNumber]) OR UPDATE([panNumber]) OR UPDATE([cinNo]) OR UPDATE([accountCode]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Organization'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Organization'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[organizationName]), ([i].[tradeName]), ([i].[mailingName]), ([i].[sapCodeTallyId]), ([i].[billingCity]), ([i].[gstNumber]), ([i].[panNumber]), ([i].[cinNo]), ([i].[accountCode])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Contact_searchGrams] ON [dbo].[Contact]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([name]) OR UPDATE([organizationName]) OR UPDATE([contactCode]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Contact'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Contact'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[name]), ([i].[organizationName]), ([i].[contactCode])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Ticket_searchGrams] ON [dbo].[Ticket]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([ticketSubject]) OR UPDATE([organizationName]) OR UPDATE([contact]) OR UPDATE([contactEmail]) OR UPDATE([ticketNumber]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Ticket'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Ticket'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[ticketSubject]), ([i].[organizationName]), ([i].[contact]), ([i].[contactEmail]), ([i].[ticketNumber])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Contract_searchGrams] ON [dbo].[Contract]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([contractTitle]) OR UPDATE([organizationName]) OR UPDATE([contact]) OR UPDATE([opportunity]) OR UPDATE([tallySerialNo]) OR UPDATE([invoiceNo]) OR UPDATE([contractNumber]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Contract'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Contract'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[contractTitle]), ([i].[organizationName]), ([i].[contact]), ([i].[opportunity]), ([i].[tallySerialNo]), ([i].[invoiceNo]), ([i].[contractNumber])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Product_searchGrams] ON [dbo].[Product]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([productName]) OR UPDATE([manufacturer]) OR UPDATE([productCategory]) OR UPDATE([productCode]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Product'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Product'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[productName]), ([i].[manufacturer]), ([i].[productCategory]), ([i].[productCode])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[EntityEmail_searchGrams] ON [dbo].[EntityEmail]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([email]) OR UPDATE([leadId]) OR UPDATE([organizationId]) OR UPDATE([contactId]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    INNER JOIN deleted AS [d] ON [g].[source] = [d].[id]
        AND (([g].[entity] = N''Lead'' AND [g].[recordId] = [d].[leadId])
          OR ([g].[entity] = N''Organization'' AND [g].[recordId] = [d].[organizationId])
          OR ([g].[entity] = N''Contact'' AND [g].[recordId] = [d].[contactId]));
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT [o].[entity], [o].[recordId], [i].[id], [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES (N''Lead'', [i].[leadId]), (N''Organization'', [i].[organizationId]), (N''Contact'', [i].[contactId])) AS [o]([entity], [recordId])
    CROSS APPLY [dbo].[searchGrams]([i].[email]) AS [s]
    WHERE [o].[recordId] IS NOT NULL;
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[SubOpportunity_searchGrams] ON [dbo].[SubOpportunity]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([invoiceNo]) OR UPDATE([subOpportunityCode]) OR UPDATE([opportunityId]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    INNER JOIN deleted AS [d] ON [g].[entity] = N''Opportunity'' AND [g].[recordId] = [d].[opportunityId] AND [g].[source] = [d].[id];
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Opportunity'', [i].[opportunityId], [i].[id], [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[invoiceNo]), ([i].[subOpportunityCode])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

-- Index every existing record (from scratch, so a re-run can't leave stale rows).
DELETE FROM [dbo].[SearchGram];
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Lead', [t].[id], N'', [s].[gram]
FROM [dbo].[Lead] AS [t] CROSS APPLY (VALUES ([t].[name]), ([t].[organizationName]), ([t].[tradeName]), ([t].[mailingName]), ([t].[gstNumber]), ([t].[leadCode])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Opportunity', [t].[id], N'', [s].[gram]
FROM [dbo].[Opportunity] AS [t] CROSS APPLY (VALUES ([t].[opportunityName]), ([t].[organizationName]), ([t].[contact]), ([t].[contactEmail]), ([t].[invoiceNo]), ([t].[opportunityCode])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Quotation', [t].[id], N'', [s].[gram]
FROM [dbo].[Quotation] AS [t] CROSS APPLY (VALUES ([t].[organizationName]), ([t].[contact]), ([t].[preparedFor]), ([t].[contactEmail]), ([t].[gstNumber]), ([t].[quotationCode])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Organization', [t].[id], N'', [s].[gram]
FROM [dbo].[Organization] AS [t] CROSS APPLY (VALUES ([t].[organizationName]), ([t].[tradeName]), ([t].[mailingName]), ([t].[sapCodeTallyId]), ([t].[billingCity]), ([t].[gstNumber]), ([t].[panNumber]), ([t].[cinNo]), ([t].[accountCode])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Contact', [t].[id], N'', [s].[gram]
FROM [dbo].[Contact] AS [t] CROSS APPLY (VALUES ([t].[name]), ([t].[organizationName]), ([t].[contactCode])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Ticket', [t].[id], N'', [s].[gram]
FROM [dbo].[Ticket] AS [t] CROSS APPLY (VALUES ([t].[ticketSubject]), ([t].[organizationName]), ([t].[contact]), ([t].[contactEmail]), ([t].[ticketNumber])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Contract', [t].[id], N'', [s].[gram]
FROM [dbo].[Contract] AS [t] CROSS APPLY (VALUES ([t].[contractTitle]), ([t].[organizationName]), ([t].[contact]), ([t].[opportunity]), ([t].[tallySerialNo]), ([t].[invoiceNo]), ([t].[contractNumber])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Product', [t].[id], N'', [s].[gram]
FROM [dbo].[Product] AS [t] CROSS APPLY (VALUES ([t].[productName]), ([t].[manufacturer]), ([t].[productCategory]), ([t].[productCode])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT [o].[entity], [o].[recordId], [e].[id], [s].[gram]
FROM [dbo].[EntityEmail] AS [e]
CROSS APPLY (VALUES (N'Lead', [e].[leadId]), (N'Organization', [e].[organizationId]), (N'Contact', [e].[contactId])) AS [o]([entity], [recordId])
CROSS APPLY [dbo].[searchGrams]([e].[email]) AS [s]
WHERE [o].[recordId] IS NOT NULL;
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Opportunity', [so].[opportunityId], [so].[id], [s].[gram]
FROM [dbo].[SubOpportunity] AS [so] CROSS APPLY (VALUES ([so].[invoiceNo]), ([so].[subOpportunityCode])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
