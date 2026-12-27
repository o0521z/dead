import { pausedAcquisitions } from "../../../../lib/activity-view";
import { connection, NextResponse, type NextRequest } from "next/server";
import { isUserVisibleWorkflowKind } from "@media-track/workflow";
import { agentApiGuard } from "../../../../lib/agent-api/guard";
import { getOwnerAccountId } from "../../../../lib/agent-api/owner";
import { getWorkflowRepository, notificationWindowSince } from "../../../../lib/workflow-runtime";

export async function GET(request: NextRequest) {
  await connection();
  const access = await agentApiGuard(request);
  if (access instanceof NextResponse) {
    return access;
  }
  const accountId = access.accountId ?? await getOwnerAccountId();
  const url = new URL(request.url);
  const limit = Math.min(Math.max(Math.trunc(Number(url.searchParams.get("limit")) || 20), 1), 100);

  const repository = getWorkflowRepository();
  const activeRuns = (await repository.listActiveWorkflowRuns(accountId)).filter((snapshot) =>
    isUserVisibleWorkflowKind(snapshot.workflowRun.kind),
  );
  const notifications = await repository.listNotifications({
    accountId,
    since: notificationWindowSince(),
    groupScheduled: true,
    limit,
  });

  const active = activeRuns.map((snapshot) => ({
    workflowRunId: snapshot.workflowRun.id,
    status: snapshot.workflowRun.status,
    progress: snapshot.workflowRun.progress,
    kind: snapshot.workflowRun.kind,
    title: snapshot.title.title,
    seasonNumber: snapshot.season.seasonNumber,
    startedAt: snapshot.workflowRun.startedAt,
    connectedStorageId: snapshot.connectedStorageId ?? null,
  }));

  const recent = notifications.map((notification) => ({
    id: notification.id,
    kind: notification.kind,
    title: notification.title,
    body: notification.body,
    createdAt: notification.createdAt,
  }));

  const paused = pausedAcquisitions(await repository.listTrackedSeasonStates(accountId));
  return NextResponse.json({ active, recent, paused });
}

export async function POST(request: NextRequest) {
  const access = await agentApiGuard(request);
  if (access instanceof NextResponse) return access;
  const { isDemoMode } = await import("../../../../lib/demo-mode");
  if (isDemoMode() || process.env.LOCAL_NAS_ENABLED !== "1") {
    return NextResponse.json({ error: "disabled" }, { status: 403 });
  }
  const accountId = access.accountId ?? await getOwnerAccountId();
  const body = await request.json().catch(() => null);
  if (typeof body?.runId !== "string" || body.action !== "cancel") {
    return NextResponse.json({ error: "invalid action" }, { status: 400 });
  }
  const { pollDownload } = await import("@media-track/workflow");
  const cancelled = await pollDownload(getWorkflowRepository(), accountId, body.runId, true);
  return NextResponse.json({ status: cancelled ? "cancelled" : "not_cancellable" });
}
