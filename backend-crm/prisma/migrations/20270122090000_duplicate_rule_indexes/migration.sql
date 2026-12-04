-- Duplicate rules (admin plan DAT-01, Jira CRM-258): indexes for the columns the duplicate rules match on that had
-- none, so a rule's check inside a save (under its application locks) is an index seek, not a table scan:
--
--   Lead(gstNumber)            leads.gstin (open leads with the same GSTIN)
--   Lead(otherPhone)           leads.mobile / contacts.mobile (a lead's other phone)
--   Lead(name)                 similar-name rules on leads (name LIKE 'first word%')
--   Contact(officePhone)       leads.mobile / contacts.mobile (a contact's office phone)
--   Organization(panNumber)    organizations.pan
--   Organization(tradeName)    organizations.name (exact trade name)
--   PartnerCompany(gstNumber)  partnerCompanies.gstin
--   PartnerCompany(panNumber)  partnerCompanies.pan
--
-- The rules themselves are a company setting (`ModuleSetting` row company / data.duplicateRules); no table, no data change.
-- Indexes only. Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270121090000_system_health).
BEGIN TRY

BEGIN TRAN;

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Lead_gstNumber_idx' AND [object_id] = OBJECT_ID(N'dbo.Lead'))
    CREATE NONCLUSTERED INDEX [Lead_gstNumber_idx] ON [dbo].[Lead]([gstNumber]);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Lead_otherPhone_idx' AND [object_id] = OBJECT_ID(N'dbo.Lead'))
    CREATE NONCLUSTERED INDEX [Lead_otherPhone_idx] ON [dbo].[Lead]([otherPhone]);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Lead_name_idx' AND [object_id] = OBJECT_ID(N'dbo.Lead'))
    CREATE NONCLUSTERED INDEX [Lead_name_idx] ON [dbo].[Lead]([name]);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Contact_officePhone_idx' AND [object_id] = OBJECT_ID(N'dbo.Contact'))
    CREATE NONCLUSTERED INDEX [Contact_officePhone_idx] ON [dbo].[Contact]([officePhone]);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Organization_panNumber_idx' AND [object_id] = OBJECT_ID(N'dbo.Organization'))
    CREATE NONCLUSTERED INDEX [Organization_panNumber_idx] ON [dbo].[Organization]([panNumber]);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Organization_tradeName_idx' AND [object_id] = OBJECT_ID(N'dbo.Organization'))
    CREATE NONCLUSTERED INDEX [Organization_tradeName_idx] ON [dbo].[Organization]([tradeName]);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'PartnerCompany_gstNumber_idx' AND [object_id] = OBJECT_ID(N'dbo.PartnerCompany'))
    CREATE NONCLUSTERED INDEX [PartnerCompany_gstNumber_idx] ON [dbo].[PartnerCompany]([gstNumber]);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'PartnerCompany_panNumber_idx' AND [object_id] = OBJECT_ID(N'dbo.PartnerCompany'))
    CREATE NONCLUSTERED INDEX [PartnerCompany_panNumber_idx] ON [dbo].[PartnerCompany]([panNumber]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
