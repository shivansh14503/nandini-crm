-- Sub-opportunities can no longer be cancelled (Jira CRM-624): the Cancelled status, its Cancel action and its
-- cancellationReason / cancelledAt / cancelledBy columns go.
--
-- A sub-opportunity already Cancelled held none of its parent's lines and counted for nothing, and there is no status
-- left to show it with, so it is taken out of the app the way a deleted record is (isDeleted, deletedAt): it leaves the
-- lists, the parent's Billing card, search, reports and the parent's delete / Closed Lost guards, and its row stays in
-- the database. Each one first gets a DELETE entry in its audit log by `system` with its status and the cancellation
-- details, so why and when it was cancelled stays readable in the audit log after the columns are dropped.
--
-- Must sort after every earlier migration (latest on main: 20270405090000_sub_opportunity_status_bill_by).
BEGIN TRY

BEGIN TRAN;

DECLARE @requestId NVARCHAR(50) = N'migration:20270406090000';
DECLARE @reason NVARCHAR(200) = N'Cancelled sub-opportunity removed: sub-opportunities can no longer be cancelled (CRM-624)';

INSERT INTO [dbo].[AuditLog] ([category], [action], [module], [entityType], [entityId], [entityCode], [entityLabel], [changedFields], [changesJson], [changedBy], [source], [requestId])
SELECT N'DATA', N'DELETE', N'opportunities', N'SubOpportunity', [s].[id], [s].[subOpportunityCode], LEFT([o].[organizationName], 200),
    N'|status|cancellationReason|cancelledAt|cancelledBy|',
    CONCAT(
        N'{"status":{"from":"Cancelled","to":null}',
        N',"cancellationReason":{"from":', CASE WHEN [s].[cancellationReason] IS NULL THEN N'null' ELSE CONCAT(N'"', STRING_ESCAPE([s].[cancellationReason], 'json'), N'"') END, N',"to":null}',
        N',"cancelledAt":{"from":', CASE WHEN [s].[cancelledAt] IS NULL THEN N'null' ELSE CONCAT(N'"', CONVERT(NVARCHAR(30), [s].[cancelledAt], 127), N'Z"') END, N',"to":null}',
        N',"cancelledBy":{"from":', CASE WHEN [s].[cancelledBy] IS NULL THEN N'null' ELSE CONCAT(N'"', STRING_ESCAPE([s].[cancelledBy], 'json'), N'"') END, N',"to":null}',
        N',"reason":"', STRING_ESCAPE(@reason, 'json'), N'"}'
    ),
    N'system', N'JOB', @requestId
FROM [dbo].[SubOpportunity] AS [s]
JOIN [dbo].[Opportunity] AS [o] ON [o].[id] = [s].[opportunityId]
WHERE [s].[status] = N'Cancelled' AND [s].[isDeleted] = 0;

UPDATE [dbo].[SubOpportunity]
SET [isDeleted] = 1, [deletedAt] = SYSUTCDATETIME(), [updatedBy] = N'system', [updatedAt] = SYSUTCDATETIME()
WHERE [status] = N'Cancelled' AND [isDeleted] = 0;

ALTER TABLE [dbo].[SubOpportunity] DROP COLUMN [cancellationReason], [cancelledAt], [cancelledBy];

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
