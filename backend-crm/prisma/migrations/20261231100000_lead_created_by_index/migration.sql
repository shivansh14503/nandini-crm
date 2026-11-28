-- Server-side Leads list (CRM-152): row-level access matches `assignedTo` OR `createdBy`. `assignedTo` already has
-- a (isDeleted, assignedTo, createdAt) index; this gives the `createdBy` half the same seek instead of a scan.
BEGIN TRY

BEGIN TRAN;

CREATE NONCLUSTERED INDEX [Lead_isDeleted_createdBy_createdAt_idx] ON [dbo].[Lead]([isDeleted], [createdBy], [createdAt]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
