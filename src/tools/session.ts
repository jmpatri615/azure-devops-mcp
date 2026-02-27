// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebApi } from "azure-devops-node-api";
import { WorkItemExpand } from "azure-devops-node-api/interfaces/WorkItemTrackingInterfaces.js";
import { z } from "zod";
import { SessionContext } from "../shared/session-context.js";
import { logger } from "../logger.js";

const SESSION_TOOLS = {
  set_context: "session_set_context",
  get_context: "session_get_context",
  clear_context: "session_clear_context",
};

function configureSessionTools(server: McpServer, tokenProvider: () => Promise<string>, connectionProvider: () => Promise<WebApi>, sessionContext: SessionContext): void {
  server.tool(
    SESSION_TOOLS.set_context,
    "Establish a session context for guard rails. Provide a pull request ID, work item ID, or build ID to automatically resolve related entities (repository, branches, linked work items, project). Once set, other tools will validate operations against this context.",
    {
      project: z.string().describe("The name or ID of the Azure DevOps project."),
      pullRequestId: z.number().optional().describe("The pull request ID to set as session context. Will auto-resolve repository, branches, and linked work items."),
      repositoryId: z.string().optional().describe("The repository ID or name. Required when setting context via pullRequestId."),
      workItemId: z.number().optional().describe("The work item ID to set as session context. Will auto-resolve linked PRs and project info."),
      buildId: z.number().optional().describe("The build ID to set as session context. Will auto-resolve repository and branch info."),
      taskType: z.enum(["pr-review", "pipeline-monitor", "work-item", "general"]).optional().default("general").describe("The type of task being performed. Helps tailor guard rail behavior."),
    },
    async ({ project, pullRequestId, repositoryId, workItemId, buildId, taskType }) => {
      try {
        const connection = await connectionProvider();

        // Start with basic context
        sessionContext.set({
          project,
          taskType,
        });

        // Auto-resolve from Pull Request
        if (pullRequestId !== undefined && repositoryId !== undefined) {
          try {
            const gitApi = await connection.getGitApi();
            const pr = await gitApi.getPullRequest(repositoryId, pullRequestId, undefined, undefined, undefined, undefined, undefined, true);

            sessionContext.set({
              pullRequestId: pr.pullRequestId,
              repositoryId: pr.repository?.id,
              repositoryName: pr.repository?.name,
              sourceBranch: pr.sourceRefName,
              targetBranch: pr.targetRefName,
              project: pr.repository?.project?.name ?? project,
              taskType: taskType ?? "pr-review",
            });

            // Resolve linked work items
            const workItemRefs = pr.workItemRefs;
            if (workItemRefs && workItemRefs.length > 0) {
              const ids = workItemRefs.map((ref) => parseInt(ref.id ?? "0", 10)).filter((id) => id > 0);
              if (ids.length > 0) {
                sessionContext.set({ workItemIds: ids });
              }
            }

            logger.info("Session context set from PR", { pullRequestId, resolvedContext: sessionContext.get() });
          } catch (error) {
            const errorMessage = error instanceof Error ? error.message : "Unknown error";
            logger.error("Failed to resolve PR context", { pullRequestId, error: errorMessage });
            // Set what we know even if resolution fails
            sessionContext.set({ pullRequestId, repositoryId });
          }
        }

        // Auto-resolve from Work Item
        if (workItemId !== undefined && pullRequestId === undefined) {
          try {
            const workItemApi = await connection.getWorkItemTrackingApi();
            const workItem = await workItemApi.getWorkItem(workItemId, undefined, undefined, WorkItemExpand.Relations, project);

            const workItemIds = [workItemId];
            sessionContext.set({
              workItemIds,
              project: workItem.fields?.["System.TeamProject"] ?? project,
              taskType: taskType ?? "work-item",
            });

            // Try to find linked PRs from relations
            if (workItem.relations) {
              for (const relation of workItem.relations) {
                if (relation.rel === "ArtifactLink" && relation.url?.includes("PullRequestId")) {
                  const prIdMatch = relation.url.match(/PullRequestId\/(\d+)/);
                  if (prIdMatch) {
                    sessionContext.set({ pullRequestId: parseInt(prIdMatch[1], 10) });
                    break;
                  }
                }
              }
            }

            logger.info("Session context set from work item", { workItemId, resolvedContext: sessionContext.get() });
          } catch (error) {
            const errorMessage = error instanceof Error ? error.message : "Unknown error";
            logger.error("Failed to resolve work item context", { workItemId, error: errorMessage });
            sessionContext.set({ workItemIds: [workItemId] });
          }
        }

        // Auto-resolve from Build
        if (buildId !== undefined && pullRequestId === undefined && workItemId === undefined) {
          try {
            const buildApi = await connection.getBuildApi();
            const build = await buildApi.getBuild(project, buildId);

            sessionContext.set({
              buildId: build.id,
              pipelineId: build.definition?.id,
              repositoryId: build.repository?.id,
              repositoryName: build.repository?.name,
              sourceBranch: build.sourceBranch,
              project: build.project?.name ?? project,
              taskType: taskType ?? "pipeline-monitor",
            });

            // Resolve work items associated with the build
            try {
              const workItemRefs = await buildApi.getBuildWorkItemsRefs(project, buildId);
              if (workItemRefs && workItemRefs.length > 0) {
                const ids = workItemRefs.map((ref) => parseInt(ref.id ?? "0", 10)).filter((id) => id > 0);
                if (ids.length > 0) {
                  sessionContext.set({ workItemIds: ids });
                }
              }
            } catch {
              // Work item resolution is best-effort
            }

            logger.info("Session context set from build", { buildId, resolvedContext: sessionContext.get() });
          } catch (error) {
            const errorMessage = error instanceof Error ? error.message : "Unknown error";
            logger.error("Failed to resolve build context", { buildId, error: errorMessage });
            sessionContext.set({ buildId });
          }
        }

        const ctx = sessionContext.get();
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  message: "Session context established successfully.",
                  guardRailMode: sessionContext.getMode(),
                  context: ctx,
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Unknown error occurred";
        return {
          content: [{ type: "text", text: `Error setting session context: ${errorMessage}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(SESSION_TOOLS.get_context, "Get the current session context including all resolved entities and guard rail mode.", {}, async () => {
    const ctx = sessionContext.get();
    const hasContext = sessionContext.hasContext();

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              hasContext,
              guardRailMode: sessionContext.getMode(),
              context: hasContext ? ctx : null,
            },
            null,
            2
          ),
        },
      ],
    };
  });

  server.tool(SESSION_TOOLS.clear_context, "Clear the current session context. Guard rails will no longer apply until a new context is set.", {}, async () => {
    sessionContext.clear();

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ message: "Session context cleared." }, null, 2),
        },
      ],
    };
  });
}

export { SESSION_TOOLS, configureSessionTools };
