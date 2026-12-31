-- SearchGram: page compression (Jira CRM-758, performance audit of 2026-12-31).
--
-- The search index (the three-letter pieces of every searched column) is the largest table by far, about 70% of the
-- database, and SQL Server Express holds at most 10 GB of data and keeps 1.4 GB of it in memory. Its rows repeat the
-- same table name and record id for every piece, which page compression stores once per page. Measured on the audit's
-- test database (12.1 million rows for 160,000 records), where the table had grown to 2.6 GB:
--
--                                 rebuilt, not compressed    page-compressed
--   SearchGram_pkey                        774 MB                 138 MB
--   SearchGram_entity_gram_idx             720 MB                 142 MB
--
-- What it costs: a save that rewrites a record's pieces (the <Table>_searchGrams triggers) takes about 1.4 ms longer
-- per record (2.8 ms to 4.2 ms). Twelve searches took 3.4 s before and 3.7 s after, a difference smaller than the one
-- between two runs (3.0 to 4.5 s). Row compression was the other choice: no cost to speak of, but 845 MB.
-- New rows are compressed as they are written; nothing in the app changes.
--
-- The rebuild locks the table while it runs (about 90 s for those 12.1 million rows), so run it with the apps stopped, as
-- the update script does. Every edition compresses from SQL Server 2016 SP1 on (before it, Enterprise only): an older
-- server keeps the table as it is. An index of this table built again later (a migration that drops and creates it)
-- must say WITH (DATA_COMPRESSION = PAGE); search.index.test.ts checks that.
--
-- Safe to run again: an index that is already page-compressed is left alone.
--
-- Must sort after every earlier migration (latest on main: 20270509090000_email_owner_indexes).
DECLARE @version NVARCHAR(40) = CAST(SERVERPROPERTY('ProductVersion') AS NVARCHAR(40));
DECLARE @major INT = CAST(PARSENAME(@version, 4) AS INT);
DECLARE @build INT = CAST(PARSENAME(@version, 2) AS INT);
-- Engine edition 3 is Enterprise (Developer and Evaluation too), 5 and 8 are Azure SQL; 13.0.4001 is 2016 SP1.
DECLARE @canCompress BIT = CASE
    WHEN CAST(SERVERPROPERTY('EngineEdition') AS INT) IN (3, 5, 8) THEN 1
    WHEN @major > 13 OR (@major = 13 AND @build >= 4001) THEN 1
    ELSE 0 END;

IF @canCompress = 0
    PRINT N'SearchGram is left uncompressed: this SQL Server edition and version has no data compression.';

IF @canCompress = 1 AND EXISTS (
    SELECT 1 FROM sys.indexes AS [i] JOIN sys.partitions AS [p] ON [p].[object_id] = [i].[object_id] AND [p].[index_id] = [i].[index_id]
    WHERE [i].[object_id] = OBJECT_ID(N'dbo.SearchGram') AND [i].[name] = N'SearchGram_pkey' AND [p].[data_compression_desc] <> N'PAGE')
    ALTER INDEX [SearchGram_pkey] ON [dbo].[SearchGram] REBUILD WITH (DATA_COMPRESSION = PAGE);

IF @canCompress = 1 AND EXISTS (
    SELECT 1 FROM sys.indexes AS [i] JOIN sys.partitions AS [p] ON [p].[object_id] = [i].[object_id] AND [p].[index_id] = [i].[index_id]
    WHERE [i].[object_id] = OBJECT_ID(N'dbo.SearchGram') AND [i].[name] = N'SearchGram_entity_gram_idx' AND [p].[data_compression_desc] <> N'PAGE')
    ALTER INDEX [SearchGram_entity_gram_idx] ON [dbo].[SearchGram] REBUILD WITH (DATA_COMPRESSION = PAGE);
