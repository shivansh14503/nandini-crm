-- Ticket: the ticket number's sort value, stored (Jira CRM-761, performance audit of 2026-12-31).
--
-- The Tickets list opens sorted by ticket number, newest first, and a number sorts by its digits read as one number
-- (TKT-0100 after TKT-0099, 2026-0042 as 20260042), whatever the Document Series pattern puts around them. That value
-- was worked out for every ticket on every request: 50 SUBSTRINGs and a STRING_AGG per row. With 30,000 tickets each
-- page of the list took 0.7 to 0.8 s, against 0.03 s for the same list sorted by date.
--
-- Now the value is a column, [ticketNumberSort], kept by the database:
--
--   [dbo].[digitsAsNumber](text)       every digit of a text, in order, as one number: 0 when it has no digit or more
--                                      than 38 of them (the rule the list's SQL had)
--   [Ticket_ticketNumberSort] trigger  sets the column whenever a ticket's number is written, so the app never
--                                      writes it and a row added by hand or by a script is right as well
--   [Ticket_isDeleted_ticketNumberSort_idx]  (isDeleted, ticketNumberSort DESC): the list's first page is read off
--                                      the index in order (the id that breaks ties is in every index already)
--
-- An update that doesn't write the ticket number ends at the trigger's first line.
--
-- Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270510090000_search_gram_compression).
EXEC(N'CREATE OR ALTER FUNCTION [dbo].[digitsAsNumber] (@text NVARCHAR(50))
RETURNS DECIMAL(38, 0)
WITH SCHEMABINDING
AS
BEGIN
    -- A binary compare, so only 0 to 9 count as digits (a plain LIKE also takes characters such as a superscript 2).
    RETURN ISNULL(TRY_CAST((
        SELECT STRING_AGG(SUBSTRING(@text, [pos].[n], 1), N'''') WITHIN GROUP (ORDER BY [pos].[n])
        FROM (VALUES (1), (2), (3), (4), (5), (6), (7), (8), (9), (10), (11), (12), (13), (14), (15), (16), (17),
                     (18), (19), (20), (21), (22), (23), (24), (25), (26), (27), (28), (29), (30), (31), (32), (33),
                     (34), (35), (36), (37), (38), (39), (40), (41), (42), (43), (44), (45), (46), (47), (48), (49),
                     (50)) AS [pos]([n])
        WHERE SUBSTRING(@text, [pos].[n], 1) LIKE N''[0-9]'' COLLATE Latin1_General_BIN2
    ) AS DECIMAL(38, 0)), 0);
END;');

IF COL_LENGTH(N'dbo.Ticket', N'ticketNumberSort') IS NULL
    ALTER TABLE [dbo].[Ticket] ADD [ticketNumberSort] DECIMAL(38, 0) NOT NULL CONSTRAINT [Ticket_ticketNumberSort_df] DEFAULT 0;

-- Existing tickets (the other triggers of the table end at their first line: none of their columns is written).
EXEC(N'UPDATE [dbo].[Ticket] SET [ticketNumberSort] = [dbo].[digitsAsNumber]([ticketNumber])
WHERE [ticketNumberSort] <> [dbo].[digitsAsNumber]([ticketNumber]);');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[Ticket_ticketNumberSort] ON [dbo].[Ticket]
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    -- Only a write of the number changes its sort value (the update below, which doesn''t write it, ends here too).
    IF NOT UPDATE([ticketNumber]) RETURN;
    UPDATE [t] SET [ticketNumberSort] = [dbo].[digitsAsNumber]([i].[ticketNumber])
    FROM [dbo].[Ticket] AS [t]
    JOIN inserted AS [i] ON [i].[id] = [t].[id]
    WHERE [t].[ticketNumberSort] <> [dbo].[digitsAsNumber]([i].[ticketNumber]);
END;');

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Ticket_isDeleted_ticketNumberSort_idx' AND [object_id] = OBJECT_ID(N'dbo.Ticket'))
    EXEC(N'CREATE NONCLUSTERED INDEX [Ticket_isDeleted_ticketNumberSort_idx] ON [dbo].[Ticket]([isDeleted], [ticketNumberSort] DESC);');
