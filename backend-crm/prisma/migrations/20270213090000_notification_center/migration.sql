-- Notification centre (admin plan COM-02, Jira CRM-338): per-user choices per notification type and channel, and
-- browser push subscriptions.
--   UserPreference: the four bell switches (inAppActivityReminder / Assigned / Invited, inAppContractRenewal) become one
--     JSON column [notificationsJson] `{ <kind>: { "bell": false } }`, holding only the switches a user had turned off
--     (NULL when none), so nobody's bell changes. The old columns and their default constraints are dropped.
--   PushSubscription: new table, one row per browser a user turned push notifications on in.
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[UserPreference] ADD [notificationsJson] NVARCHAR(MAX);

EXEC('
UPDATE [dbo].[UserPreference]
SET [notificationsJson] = N''{'' + STUFF(
        CASE WHEN [inAppActivityReminder] = 0 THEN N'',"activity_reminder":{"bell":false}'' ELSE N'''' END
      + CASE WHEN [inAppActivityAssigned] = 0 THEN N'',"activity_assigned":{"bell":false}'' ELSE N'''' END
      + CASE WHEN [inAppActivityInvited] = 0 THEN N'',"activity_invited":{"bell":false}'' ELSE N'''' END
      + CASE WHEN [inAppContractRenewal] = 0 THEN N'',"contract_renewal":{"bell":false}'' ELSE N'''' END,
    1, 1, N'''') + N''}''
WHERE [inAppActivityReminder] = 0 OR [inAppActivityAssigned] = 0 OR [inAppActivityInvited] = 0 OR [inAppContractRenewal] = 0;
');

-- AlterTable
ALTER TABLE [dbo].[UserPreference] DROP CONSTRAINT [UserPreference_inAppActivityReminder_df], [UserPreference_inAppActivityAssigned_df], [UserPreference_inAppActivityInvited_df], [UserPreference_inAppContractRenewal_df];
ALTER TABLE [dbo].[UserPreference] DROP COLUMN [inAppActivityReminder], [inAppActivityAssigned], [inAppActivityInvited], [inAppContractRenewal];

-- CreateTable
CREATE TABLE [dbo].[PushSubscription] (
    [id] NVARCHAR(50) NOT NULL,
    [userId] INT NOT NULL,
    [endpointHash] CHAR(64) NOT NULL,
    [endpoint] NVARCHAR(MAX) NOT NULL,
    [p256dh] NVARCHAR(200) NOT NULL,
    [auth] NVARCHAR(100) NOT NULL,
    [deviceLabel] NVARCHAR(100) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PushSubscription_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [lastSentAt] DATETIME2,
    [failures] INT NOT NULL CONSTRAINT [PushSubscription_failures_df] DEFAULT 0,
    CONSTRAINT [PushSubscription_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [PushSubscription_endpointHash_key] UNIQUE NONCLUSTERED ([endpointHash])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PushSubscription_userId_idx] ON [dbo].[PushSubscription]([userId]);

-- AddForeignKey
ALTER TABLE [dbo].[PushSubscription] ADD CONSTRAINT [PushSubscription_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[Users]([Id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
