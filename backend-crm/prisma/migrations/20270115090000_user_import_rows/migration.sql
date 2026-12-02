-- Bulk add users from a sheet (Admin › Users, SEC-11b, Jira CRM-222): a batch sent again is not added twice.
--
--   UserImportRows   one row per user a bulk add created: the import's id, the sheet row, the user, and the invite
--                    email's outcome once tried. Written in the same transaction as the user; unique per
--                    (importId, rowNumber), so a batch re-sent after its answer was lost (a client timeout) reports
--                    those rows as added instead of creating them again. CASCADE from Users.
--
-- Must sort after every earlier migration (latest on main: 20270114090000_mass_action_subject_user).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[UserImportRows] (
    [id] INT NOT NULL IDENTITY(1,1),
    [importId] NVARCHAR(36) NOT NULL,
    [rowNumber] INT NOT NULL,
    [userId] INT NOT NULL,
    [inviteStatus] NVARCHAR(20),
    [inviteError] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [UserImportRows_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [UserImportRows_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [UserImportRows_importId_rowNumber_key] UNIQUE NONCLUSTERED ([importId],[rowNumber])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [UserImportRows_userId_idx] ON [dbo].[UserImportRows]([userId]);

-- AddForeignKey
ALTER TABLE [dbo].[UserImportRows] ADD CONSTRAINT [UserImportRows_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[Users]([Id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
