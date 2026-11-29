-- Row-level access on the server-side lists (CRM-160) matches `assignedTo` OR `createdBy`. Lead got the `createdBy`
-- half in 20261231100000_lead_created_by_index; this gives every other scoped module the same seek, and adds the
-- missing `assignedTo` half to Organization and Referral, instead of a scan for "Own" / "Group" users.
-- Index-only: `prisma migrate diff` also re-created the UserPhoto_userId_fkey constraint (pre-existing drift, not
-- part of this change) and is left out; no hand-written filtered index is touched.
BEGIN TRY

BEGIN TRAN;

CREATE NONCLUSTERED INDEX [Activity_isDeleted_createdBy_createdAt_idx] ON [dbo].[Activity]([isDeleted], [createdBy], [createdAt]);

CREATE NONCLUSTERED INDEX [Contact_isDeleted_createdBy_createdAt_idx] ON [dbo].[Contact]([isDeleted], [createdBy], [createdAt]);

CREATE NONCLUSTERED INDEX [Contract_isDeleted_createdBy_createdAt_idx] ON [dbo].[Contract]([isDeleted], [createdBy], [createdAt]);

CREATE NONCLUSTERED INDEX [Opportunity_isDeleted_createdBy_createdAt_idx] ON [dbo].[Opportunity]([isDeleted], [createdBy], [createdAt]);

CREATE NONCLUSTERED INDEX [Organization_isDeleted_assignedTo_createdAt_idx] ON [dbo].[Organization]([isDeleted], [assignedTo], [createdAt]);

CREATE NONCLUSTERED INDEX [Organization_isDeleted_createdBy_createdAt_idx] ON [dbo].[Organization]([isDeleted], [createdBy], [createdAt]);

CREATE NONCLUSTERED INDEX [Quotation_isDeleted_createdBy_createdAt_idx] ON [dbo].[Quotation]([isDeleted], [createdBy], [createdAt]);

CREATE NONCLUSTERED INDEX [Referral_isDeleted_assignedTo_createdAt_idx] ON [dbo].[Referral]([isDeleted], [assignedTo], [createdAt]);

CREATE NONCLUSTERED INDEX [Referral_isDeleted_createdBy_createdAt_idx] ON [dbo].[Referral]([isDeleted], [createdBy], [createdAt]);

CREATE NONCLUSTERED INDEX [Ticket_isDeleted_createdBy_createdAt_idx] ON [dbo].[Ticket]([isDeleted], [createdBy], [createdAt]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
