BEGIN TRY

BEGIN TRAN;

-- What a record that isn't approved can't do (CRM-653): null = every hold of the process's module.
ALTER TABLE [dbo].[ApprovalProcess] ADD [holdsJson] NVARCHAR(max);

-- A record's Approval Status (CRM-652), kept by the approvals engine. Filled as records are saved or decided.
CREATE TABLE [dbo].[ApprovalStatus] (
    [module] NVARCHAR(30) NOT NULL,
    [entityId] NVARCHAR(50) NOT NULL,
    [status] NVARCHAR(30) NOT NULL,
    [processId] NVARCHAR(50),
    [requestId] NVARCHAR(50),
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [ApprovalStatus_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ApprovalStatus_pkey] PRIMARY KEY CLUSTERED ([module],[entityId])
);

CREATE NONCLUSTERED INDEX [ApprovalStatus_module_status_idx] ON [dbo].[ApprovalStatus]([module], [status]);

-- While approvals are on, each record keeps its last request's status (a cancelled request leaves none).
INSERT INTO [dbo].[ApprovalStatus] ([module], [entityId], [status], [processId], [requestId], [updatedAt])
SELECT r.[module], r.[entityId],
       CASE r.[status] WHEN N'pending' THEN N'Waiting for Approval' WHEN N'approved' THEN N'Approved' WHEN N'rejected' THEN N'Rejected' ELSE N'Recalled' END,
       r.[processId], r.[id], ISNULL(r.[closedAt], r.[submittedAt])
FROM [dbo].[ApprovalRequest] r
WHERE r.[status] <> N'cancelled'
  AND EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] s WHERE s.[module] = N'company' AND s.[key] = N'automation.approvals' AND s.[valueJson] LIKE N'%"enabled":true%')
  AND NOT EXISTS (
      SELECT 1 FROM [dbo].[ApprovalRequest] n
      WHERE n.[module] = r.[module] AND n.[entityId] = r.[entityId] AND n.[status] <> N'cancelled'
        AND (n.[submittedAt] > r.[submittedAt] OR (n.[submittedAt] = r.[submittedAt] AND n.[id] > r.[id]))
  );

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
