BEGIN TRY

BEGIN TRAN;

-- Customer 360 (Jira CRM-718): how a customer's health stood in a month (risk | watch | good | new), written every night by the
-- reminders worker, so a month that is over keeps the one of its last day. Rows go with their organization.

-- CreateTable
CREATE TABLE [dbo].[CustomerHealthMonth] (
    [organizationId] NVARCHAR(50) NOT NULL,
    [month] CHAR(7) NOT NULL,
    [level] NVARCHAR(10) NOT NULL,
    CONSTRAINT [CustomerHealthMonth_pkey] PRIMARY KEY CLUSTERED ([organizationId],[month])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CustomerHealthMonth_month_idx] ON [dbo].[CustomerHealthMonth]([month]);

-- AddForeignKey
ALTER TABLE [dbo].[CustomerHealthMonth] ADD CONSTRAINT [CustomerHealthMonth_organizationId_fkey] FOREIGN KEY ([organizationId]) REFERENCES [dbo].[Organization]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
