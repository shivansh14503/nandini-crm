-- Global search index: more searchable fields (Admin › Customization › Global Search, Jira CRM-574). An admin now picks
-- which fields global search matches, among a fixed list per module (backend search.catalog.ts). Every text column of
-- that list must be in the search index (SearchGram, migration 20270319090000), or a record matching on a field an admin
-- switched on would go missing when the index narrows a search. This adds the list's columns that weren't indexed yet:
--   Lead: designation, department, primaryCity, referredBy, partnerCompany
--   Opportunity: referredBy, partnerCompany, leadGivenBy, panNumber
--   Quotation: mailingName, billingCity
--   Organization: shippingCity, tanNumber, msmeRegnNumber
--   Contact: designation, department
--   Ticket: natureOfCall
--   Product: contractTitle
-- Each of these tables' `<Table>_searchGrams` trigger is redefined with its full column list (the earlier ones plus
-- these) and its records are indexed again (their own columns only, `source` ''; emails and sub-opportunities keep
-- their rows). Contract is unchanged. The index stays a superset of what search reads whatever the admin switches on,
-- so the setting never needs a re-index.
--
-- Safe to run again: the triggers are CREATE OR ALTER and each table's rows are rebuilt from scratch.
--
-- Must sort after every earlier migration (latest on main: 20270323090000_gst_number_everywhere).
BEGIN TRY

BEGIN TRAN;

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Lead_searchGrams] ON [dbo].[Lead]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([name]) OR UPDATE([organizationName]) OR UPDATE([tradeName]) OR UPDATE([mailingName]) OR UPDATE([gstNumber]) OR UPDATE([leadCode]) OR UPDATE([designation]) OR UPDATE([department]) OR UPDATE([primaryCity]) OR UPDATE([referredBy]) OR UPDATE([partnerCompany]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Lead'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Lead'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[name]), ([i].[organizationName]), ([i].[tradeName]), ([i].[mailingName]), ([i].[gstNumber]), ([i].[leadCode]), ([i].[designation]), ([i].[department]), ([i].[primaryCity]), ([i].[referredBy]), ([i].[partnerCompany])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Opportunity_searchGrams] ON [dbo].[Opportunity]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([opportunityName]) OR UPDATE([organizationName]) OR UPDATE([contact]) OR UPDATE([contactEmail]) OR UPDATE([invoiceNo]) OR UPDATE([opportunityCode]) OR UPDATE([referredBy]) OR UPDATE([partnerCompany]) OR UPDATE([leadGivenBy]) OR UPDATE([panNumber]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Opportunity'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Opportunity'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[opportunityName]), ([i].[organizationName]), ([i].[contact]), ([i].[contactEmail]), ([i].[invoiceNo]), ([i].[opportunityCode]), ([i].[referredBy]), ([i].[partnerCompany]), ([i].[leadGivenBy]), ([i].[panNumber])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Quotation_searchGrams] ON [dbo].[Quotation]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([organizationName]) OR UPDATE([contact]) OR UPDATE([preparedFor]) OR UPDATE([contactEmail]) OR UPDATE([gstNumber]) OR UPDATE([quotationCode]) OR UPDATE([mailingName]) OR UPDATE([billingCity]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Quotation'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Quotation'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[organizationName]), ([i].[contact]), ([i].[preparedFor]), ([i].[contactEmail]), ([i].[gstNumber]), ([i].[quotationCode]), ([i].[mailingName]), ([i].[billingCity])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Organization_searchGrams] ON [dbo].[Organization]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([organizationName]) OR UPDATE([tradeName]) OR UPDATE([mailingName]) OR UPDATE([sapCodeTallyId]) OR UPDATE([billingCity]) OR UPDATE([gstNumber]) OR UPDATE([panNumber]) OR UPDATE([cinNo]) OR UPDATE([accountCode]) OR UPDATE([shippingCity]) OR UPDATE([tanNumber]) OR UPDATE([msmeRegnNumber]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Organization'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Organization'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[organizationName]), ([i].[tradeName]), ([i].[mailingName]), ([i].[sapCodeTallyId]), ([i].[billingCity]), ([i].[gstNumber]), ([i].[panNumber]), ([i].[cinNo]), ([i].[accountCode]), ([i].[shippingCity]), ([i].[tanNumber]), ([i].[msmeRegnNumber])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Contact_searchGrams] ON [dbo].[Contact]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([name]) OR UPDATE([organizationName]) OR UPDATE([contactCode]) OR UPDATE([designation]) OR UPDATE([department]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Contact'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Contact'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[name]), ([i].[organizationName]), ([i].[contactCode]), ([i].[designation]), ([i].[department])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Ticket_searchGrams] ON [dbo].[Ticket]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([ticketSubject]) OR UPDATE([organizationName]) OR UPDATE([contact]) OR UPDATE([contactEmail]) OR UPDATE([ticketNumber]) OR UPDATE([natureOfCall]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Ticket'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Ticket'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[ticketSubject]), ([i].[organizationName]), ([i].[contact]), ([i].[contactEmail]), ([i].[ticketNumber]), ([i].[natureOfCall])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Product_searchGrams] ON [dbo].[Product]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) AND NOT (UPDATE([productName]) OR UPDATE([manufacturer]) OR UPDATE([productCategory]) OR UPDATE([productCode]) OR UPDATE([contractTitle]) OR UPDATE([id])) RETURN;
    DELETE [g] FROM [dbo].[SearchGram] AS [g]
    WHERE [g].[entity] = N''Product'' AND [g].[source] = N'''' AND [g].[recordId] IN (SELECT [id] FROM deleted);
    INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
    SELECT DISTINCT N''Product'', [i].[id], N'''', [s].[gram]
    FROM inserted AS [i]
    CROSS APPLY (VALUES ([i].[productName]), ([i].[manufacturer]), ([i].[productCategory]), ([i].[productCode]), ([i].[contractTitle])) AS [v]([text])
    CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
END;');

-- Index every existing record of these tables again (from scratch, so a re-run can't leave stale rows).
DELETE FROM [dbo].[SearchGram] WHERE [entity] = N'Lead' AND [source] = N'';
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Lead', [t].[id], N'', [s].[gram]
FROM [dbo].[Lead] AS [t] CROSS APPLY (VALUES ([t].[name]), ([t].[organizationName]), ([t].[tradeName]), ([t].[mailingName]), ([t].[gstNumber]), ([t].[leadCode]), ([t].[designation]), ([t].[department]), ([t].[primaryCity]), ([t].[referredBy]), ([t].[partnerCompany])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
DELETE FROM [dbo].[SearchGram] WHERE [entity] = N'Opportunity' AND [source] = N'';
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Opportunity', [t].[id], N'', [s].[gram]
FROM [dbo].[Opportunity] AS [t] CROSS APPLY (VALUES ([t].[opportunityName]), ([t].[organizationName]), ([t].[contact]), ([t].[contactEmail]), ([t].[invoiceNo]), ([t].[opportunityCode]), ([t].[referredBy]), ([t].[partnerCompany]), ([t].[leadGivenBy]), ([t].[panNumber])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
DELETE FROM [dbo].[SearchGram] WHERE [entity] = N'Quotation' AND [source] = N'';
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Quotation', [t].[id], N'', [s].[gram]
FROM [dbo].[Quotation] AS [t] CROSS APPLY (VALUES ([t].[organizationName]), ([t].[contact]), ([t].[preparedFor]), ([t].[contactEmail]), ([t].[gstNumber]), ([t].[quotationCode]), ([t].[mailingName]), ([t].[billingCity])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
DELETE FROM [dbo].[SearchGram] WHERE [entity] = N'Organization' AND [source] = N'';
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Organization', [t].[id], N'', [s].[gram]
FROM [dbo].[Organization] AS [t] CROSS APPLY (VALUES ([t].[organizationName]), ([t].[tradeName]), ([t].[mailingName]), ([t].[sapCodeTallyId]), ([t].[billingCity]), ([t].[gstNumber]), ([t].[panNumber]), ([t].[cinNo]), ([t].[accountCode]), ([t].[shippingCity]), ([t].[tanNumber]), ([t].[msmeRegnNumber])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
DELETE FROM [dbo].[SearchGram] WHERE [entity] = N'Contact' AND [source] = N'';
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Contact', [t].[id], N'', [s].[gram]
FROM [dbo].[Contact] AS [t] CROSS APPLY (VALUES ([t].[name]), ([t].[organizationName]), ([t].[contactCode]), ([t].[designation]), ([t].[department])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
DELETE FROM [dbo].[SearchGram] WHERE [entity] = N'Ticket' AND [source] = N'';
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Ticket', [t].[id], N'', [s].[gram]
FROM [dbo].[Ticket] AS [t] CROSS APPLY (VALUES ([t].[ticketSubject]), ([t].[organizationName]), ([t].[contact]), ([t].[contactEmail]), ([t].[ticketNumber]), ([t].[natureOfCall])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];
DELETE FROM [dbo].[SearchGram] WHERE [entity] = N'Product' AND [source] = N'';
INSERT INTO [dbo].[SearchGram] ([entity], [recordId], [source], [gram])
SELECT DISTINCT N'Product', [t].[id], N'', [s].[gram]
FROM [dbo].[Product] AS [t] CROSS APPLY (VALUES ([t].[productName]), ([t].[manufacturer]), ([t].[productCategory]), ([t].[productCode]), ([t].[contractTitle])) AS [v]([text]) CROSS APPLY [dbo].[searchGrams]([v].[text]) AS [s];

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
