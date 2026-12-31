-- EntityEmail: each owner index also holds the address (Jira CRM-755, performance audit of 2026-12-31).
--
-- Every text search over records with an email list asks "has this record an address containing the text": global
-- search, the Leads, Contacts and Referrals lists (search box and the Filter dialog's Email conditions) and the
-- contact picker. The owner indexes held only the owner id, so SQL Server had to open the row for each address. It
-- read the email index (IX_EntityEmail_email_owner, which holds the owner ids) instead, as a LIKE range that for
-- '%text%' is the whole index, once for every record: 50,000 leads times 90,000 addresses. Global search, the contact
-- picker and the Leads and Contacts list searches failed after 15 s on common words.
--
-- With the address in the owner index the check is one seek per record, answered from the index alone: the same
-- searches take 0.02 to 1.5 s.
--
--   EntityEmail_organizationId_email_idx   (organizationId, email)   replaces EntityEmail_organizationId_idx
--   EntityEmail_contactId_email_idx        (contactId, email)        replaces EntityEmail_contactId_idx
--   EntityEmail_leadId_email_idx           (leadId, email)           replaces EntityEmail_leadId_idx
--   EntityEmail_referralId_email_idx       (referralId, email)       replaces EntityEmail_referralId_idx
--
-- The new index is created before the old one is dropped, so each foreign key keeps an index throughout.
-- Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270508090000_foreign_key_indexes).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'EntityEmail_organizationId_email_idx' AND [object_id] = OBJECT_ID(N'dbo.EntityEmail'))
    CREATE NONCLUSTERED INDEX [EntityEmail_organizationId_email_idx] ON [dbo].[EntityEmail]([organizationId], [email]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'EntityEmail_contactId_email_idx' AND [object_id] = OBJECT_ID(N'dbo.EntityEmail'))
    CREATE NONCLUSTERED INDEX [EntityEmail_contactId_email_idx] ON [dbo].[EntityEmail]([contactId], [email]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'EntityEmail_leadId_email_idx' AND [object_id] = OBJECT_ID(N'dbo.EntityEmail'))
    CREATE NONCLUSTERED INDEX [EntityEmail_leadId_email_idx] ON [dbo].[EntityEmail]([leadId], [email]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'EntityEmail_referralId_email_idx' AND [object_id] = OBJECT_ID(N'dbo.EntityEmail'))
    CREATE NONCLUSTERED INDEX [EntityEmail_referralId_email_idx] ON [dbo].[EntityEmail]([referralId], [email]);

IF EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'EntityEmail_organizationId_idx' AND [object_id] = OBJECT_ID(N'dbo.EntityEmail'))
    DROP INDEX [EntityEmail_organizationId_idx] ON [dbo].[EntityEmail];

IF EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'EntityEmail_contactId_idx' AND [object_id] = OBJECT_ID(N'dbo.EntityEmail'))
    DROP INDEX [EntityEmail_contactId_idx] ON [dbo].[EntityEmail];

IF EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'EntityEmail_leadId_idx' AND [object_id] = OBJECT_ID(N'dbo.EntityEmail'))
    DROP INDEX [EntityEmail_leadId_idx] ON [dbo].[EntityEmail];

IF EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'EntityEmail_referralId_idx' AND [object_id] = OBJECT_ID(N'dbo.EntityEmail'))
    DROP INDEX [EntityEmail_referralId_idx] ON [dbo].[EntityEmail];
