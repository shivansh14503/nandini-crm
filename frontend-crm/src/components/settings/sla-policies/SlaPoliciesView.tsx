"use client";

import React, { useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  IconButton,
  Skeleton,
  Switch,
  Tooltip,
  Typography,
} from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import TimerOutlinedIcon from "@mui/icons-material/TimerOutlined";
import RuleRoundedIcon from "@mui/icons-material/RuleRounded";
import InsightsOutlinedIcon from "@mui/icons-material/InsightsOutlined";
import { AppToast } from "@/components/common/AppToast";
import {
  deleteIconButtonSx,
  iconButtonSx,
} from "@/components/settings/duplicate-rules/duplicateRulesUi";
import {
  Badge,
  ConfirmDeleteDialog,
  DragHandle,
  EmptyState,
  PillTabs,
  errorMessage,
  primaryButtonSx,
  surfaceSx,
} from "@/components/settings/form-customization/builderUi";
import { useDragReorder } from "@/components/settings/form-customization/useDragReorder";
import {
  conditionsSummary,
  smallText,
} from "@/components/settings/workflows/workflowUi";
import {
  useSlaPolicies,
  useSlaPolicyMutations,
  useSlaPolicyOptions,
} from "@/hooks/queries/useSlaPolicies";
import { getCrmUsers } from "@/services/masterData.store";
import type { SlaPolicy, SlaPolicyInput } from "@/types/sla.types";
import { SlaPolicyDialog } from "./SlaPolicyDialog";
import { SlaReportPanel } from "./SlaReportPanel";
import { durationText } from "./slaPolicyUi";

type Tab = "policies" | "report";

/** "First response 1 business hour · resolution 8 business hours". */
function targetsSummary(policy: SlaPolicy): string {
  const parts: string[] = [];
  if (policy.firstResponseMinutes !== null)
    parts.push(`First response ${durationText(policy.firstResponseMinutes)}`);
  if (policy.resolutionMinutes !== null)
    parts.push(
      `${parts.length ? "resolution" : "Resolution"} ${durationText(policy.resolutionMinutes)}`,
    );
  return parts.join(" · ");
}

/** "Reassign to Asha Rao · priority to Urgent", or nothing beyond the notices. */
function breachSummary(
  policy: SlaPolicy,
  userName: (username: string) => string,
): string {
  const parts: string[] = [];
  if (policy.escalateTo)
    parts.push(`reassign to ${userName(policy.escalateTo)}`);
  if (policy.escalatePriority)
    parts.push(`priority to ${policy.escalatePriority}`);
  return parts.length ? `Notify, ${parts.join(", ")}` : "Notify";
}

/**
 * Admin › Service setup › SLA Policies (AUT-04, Jira CRM-437): the policies in order (drag: a ticket follows the first
 * policy whose conditions it meets), each with its times, pausing statuses and breach actions; and the SLA report.
 */
export function SlaPoliciesView() {
  const [tab, setTab] = useState<Tab>("policies");
  const policies = useSlaPolicies();
  const options = useSlaPolicyOptions();
  const mutations = useSlaPolicyMutations();
  const [editing, setEditing] = useState<SlaPolicy | "new" | null>(null);
  const [deleting, setDeleting] = useState<SlaPolicy | null>(null);
  const [toast, setToast] = useState<{
    open: boolean;
    message: string;
    severity: "success" | "error";
  }>({ open: false, message: "", severity: "success" });
  const notify = (message: string, severity: "success" | "error" = "success") =>
    setToast({ open: true, message, severity });

  const list = policies.data ?? [];
  const activeCount = list.filter((p) => p.isActive).length;
  const fields = options.data?.fields ?? [];
  const busy =
    mutations.reorder.isPending ||
    mutations.setActive.isPending ||
    mutations.remove.isPending;

  const users = useMemo(
    () =>
      new Map(
        getCrmUsers().map((u) => [
          u.username.toLowerCase(),
          u.name || u.username,
        ]),
      ),
    [],
  );
  const userName = (username: string) =>
    users.get(username.toLowerCase()) ?? username;

  const { orderedItems, getRowDragProps } = useDragReorder({
    items: list,
    canDrag: !busy,
    onReorder: (ids) =>
      mutations.reorder.mutate(ids, {
        onError: (err) =>
          notify(errorMessage(err, "Could not change the order."), "error"),
      }),
  });

  const toggle = (policy: SlaPolicy, isActive: boolean) =>
    mutations.setActive.mutate(
      { policy, isActive },
      {
        onSuccess: () =>
          notify(
            isActive
              ? `"${policy.name}" is on. Open tickets are being matched again.`
              : `"${policy.name}" is off. Open tickets are being matched again.`,
          ),
        onError: (err) =>
          notify(errorMessage(err, "Could not change the policy."), "error"),
      },
    );

  const savePolicy = async (input: SlaPolicyInput) => {
    if (editing && editing !== "new")
      await mutations.update.mutateAsync({ policy: editing, input });
    else await mutations.create.mutateAsync(input);
    notify(
      editing === "new"
        ? "Policy added. Open tickets are being matched to it."
        : "Policy saved. Open tickets are being matched again.",
    );
    setEditing(null);
  };

  const confirmDelete = () => {
    if (!deleting) return;
    const name = deleting.name;
    mutations.remove.mutate(deleting.id, {
      onSuccess: () => notify(`"${name}" deleted.`),
      onError: (err) =>
        notify(errorMessage(err, "Could not delete the policy."), "error"),
    });
    setDeleting(null);
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography
          component="h1"
          sx={{
            fontSize: { xs: "1.15rem", md: "1.3rem" },
            fontWeight: 800,
            color: "var(--crm-slate-900)",
          }}
        >
          SLA Policies
        </Typography>
        <Typography
          sx={{
            mt: 0.5,
            fontSize: "0.85rem",
            color: "var(--mui-palette-text-secondary)",
            maxWidth: 820,
          }}
        >
          How fast tickets must be answered and resolved, counted in the
          company&apos;s business hours. Each ticket gets a timer from the first
          policy that covers it; the Tickets list shows the time left, and the
          people working the ticket are warned at 75% and when the time is
          missed.
        </Typography>
      </Box>

      <PillTabs<Tab>
        items={[
          {
            key: "policies",
            label: "Policies",
            icon: <RuleRoundedIcon sx={{ fontSize: 18 }} />,
            count: list.length,
          },
          {
            key: "report",
            label: "Report",
            icon: <InsightsOutlinedIcon sx={{ fontSize: 18 }} />,
          },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === "report" ? (
        <SlaReportPanel />
      ) : (
        <Box
          sx={{
            ...surfaceSx,
            p: { xs: 1.5, md: 2 },
            display: "flex",
            flexDirection: "column",
            gap: 1.5,
            minWidth: 0,
          }}
        >
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              flexWrap: "wrap",
            }}
          >
            <Box sx={{ flex: "1 1 220px", minWidth: 0 }}>
              <Typography
                sx={{
                  fontSize: "0.92rem",
                  fontWeight: 700,
                  color: "var(--crm-slate-900)",
                }}
              >
                Policies
                {list.length ? ` (${activeCount} of ${list.length} on)` : ""}
              </Typography>
              {list.length > 1 && (
                <Typography sx={smallText}>
                  A ticket follows the first policy whose conditions it meets.
                  Drag a policy by its grip to change the order.
                </Typography>
              )}
            </Box>
            <Button
              variant="contained"
              startIcon={<AddRoundedIcon />}
              sx={{ ...primaryButtonSx, minHeight: 40 }}
              onClick={() => setEditing("new")}
              disabled={!options.data}
            >
              Add policy
            </Button>
          </Box>
          {options.isError && (
            <Alert severity="error">
              {errorMessage(options.error, "Could not load the ticket fields.")}
            </Alert>
          )}
          {policies.isLoading ? (
            <Skeleton variant="rounded" height={120} />
          ) : policies.isError ? (
            <Alert severity="error">
              {errorMessage(policies.error, "Could not load the policies.")}
            </Alert>
          ) : orderedItems.length === 0 ? (
            <EmptyState
              icon={<TimerOutlinedIcon sx={{ fontSize: 36 }} />}
              title="No policies yet"
              description="Add a policy, for example: Urgent tickets are answered within 30 minutes and resolved within 4 business hours. Tickets without a policy have no SLA timer."
            />
          ) : (
            <Box
              component="ol"
              sx={{
                m: 0,
                p: 0,
                display: "flex",
                flexDirection: "column",
                gap: 1,
              }}
            >
              {orderedItems.map((policy, i) => (
                <Box
                  component="li"
                  key={policy.id}
                  {...getRowDragProps(policy)}
                  sx={{
                    listStyle: "none",
                    p: 1.5,
                    borderRadius: "10px",
                    border: "1px solid var(--mui-palette-border-main)",
                    backgroundColor: policy.isActive
                      ? "var(--mui-palette-background-paper)"
                      : "var(--mui-palette-background-subtle)",
                    display: "flex",
                    gap: 1.25,
                    flexWrap: "wrap",
                    alignItems: "flex-start",
                    minWidth: 0,
                  }}
                >
                  <Box sx={{ pt: 0.25 }}>
                    <DragHandle title="Drag to reorder" disabled={busy} />
                  </Box>
                  <Box sx={{ flex: "1 1 260px", minWidth: 0 }}>
                    <Box
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        gap: 1,
                        flexWrap: "wrap",
                      }}
                    >
                      <Typography
                        sx={{
                          fontSize: "0.9rem",
                          fontWeight: 700,
                          color: "var(--crm-slate-900)",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {i + 1}. {policy.name}
                      </Typography>
                      {!policy.isActive && <Badge tone="neutral">Off</Badge>}
                    </Box>
                    <Typography sx={{ ...smallText, mt: 0.5 }}>
                      <strong>For:</strong>{" "}
                      {policy.conditions.conditions.length
                        ? conditionsSummary(policy.conditions, fields)
                        : "Every ticket"}
                    </Typography>
                    <Typography sx={smallText}>
                      <strong>Times:</strong> {targetsSummary(policy)}
                    </Typography>
                    {policy.pauseStatuses.length > 0 && (
                      <Typography sx={smallText}>
                        <strong>Paused while:</strong>{" "}
                        {policy.pauseStatuses.join(", ")}
                      </Typography>
                    )}
                    <Typography sx={smallText}>
                      <strong>When missed:</strong>{" "}
                      {breachSummary(policy, userName)}
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 0.75,
                      flexWrap: "wrap",
                      ml: "auto",
                    }}
                  >
                    <Tooltip title={policy.isActive ? "Turn off" : "Turn on"}>
                      <Switch
                        size="small"
                        checked={policy.isActive}
                        disabled={busy}
                        onChange={(e) => toggle(policy, e.target.checked)}
                        slotProps={{
                          input: { "aria-label": `${policy.name} on` },
                        }}
                      />
                    </Tooltip>
                    <Tooltip title="Edit">
                      <span>
                        <IconButton
                          aria-label={`Edit ${policy.name}`}
                          sx={iconButtonSx}
                          disabled={!options.data}
                          onClick={() => setEditing(policy)}
                        >
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title="Delete">
                      <IconButton
                        aria-label={`Delete ${policy.name}`}
                        sx={deleteIconButtonSx}
                        disabled={busy}
                        onClick={() => setDeleting(policy)}
                      >
                        <DeleteOutlineRoundedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </Box>
                </Box>
              ))}
            </Box>
          )}
        </Box>
      )}

      {editing && options.data && (
        <SlaPolicyDialog
          key={editing === "new" ? "new" : editing.id}
          policy={editing === "new" ? null : editing}
          options={options.data}
          saving={mutations.create.isPending || mutations.update.isPending}
          onSave={savePolicy}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDeleteDialog
        open={Boolean(deleting)}
        title="Delete this policy?"
        onConfirm={confirmDelete}
        onClose={() => setDeleting(null)}
      >
        <Typography sx={{ fontSize: "0.85rem", overflowWrap: "anywhere" }}>
          &quot;{deleting?.name}&quot; stops timing tickets. Its open tickets
          move to the next policy that covers them, or lose their timer. Closed
          tickets keep the result they ended with.
        </Typography>
      </ConfirmDeleteDialog>
      <AppToast
        open={toast.open}
        message={toast.message}
        severity={toast.severity}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </Box>
  );
}
