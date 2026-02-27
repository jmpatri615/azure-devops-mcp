// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { CORE_TOOLS } from "./tools/core.js";
import { SESSION_TOOLS } from "./tools/session.js";

function configurePrompts(server: McpServer) {
  server.prompt("Projects", "Lists all projects in the Azure DevOps organization.", {}, () => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: String.raw`
# Task
Use the '${CORE_TOOLS.list_projects}' tool to retrieve all 'wellFormed' projects in the current Azure DevOps organization.
Present the results in alphabetical order in a table with the following columns: Name and ID.`,
        },
      },
    ],
  }));

  server.prompt(
    "Review PR",
    "Set session context for a pull request and begin reviewing it.",
    {
      project: z.string().describe("The project name or ID"),
      repositoryId: z.string().describe("The repository ID"),
      pullRequestId: z.string().describe("The pull request ID to review"),
    },
    ({ project, repositoryId, pullRequestId }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: String.raw`
# Task: Review Pull Request #${pullRequestId}

First, use the '${SESSION_TOOLS.set_context}' tool to establish session context:
- project: "${project}"
- repositoryId: "${repositoryId}"
- pullRequestId: ${pullRequestId}
- taskType: "pr-review"

Then review the pull request:
1. Get the PR details using 'repo_get_pull_request_by_id'
2. List the PR threads using 'repo_list_pull_request_threads'
3. Provide a summary of the PR including title, description, source/target branches, and any open review threads`,
          },
        },
      ],
    })
  );

  server.prompt(
    "Monitor Pipeline",
    "Set session context for a pipeline build and begin monitoring it.",
    {
      project: z.string().describe("The project name or ID"),
      buildId: z.string().describe("The build ID to monitor"),
    },
    ({ project, buildId }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: String.raw`
# Task: Monitor Pipeline Build #${buildId}

First, use the '${SESSION_TOOLS.set_context}' tool to establish session context:
- project: "${project}"
- buildId: ${buildId}
- taskType: "pipeline-monitor"

Then monitor the build:
1. Get the build status using 'pipelines_get_build_status'
2. Get the build log using 'pipelines_get_build_log'
3. Provide a summary of the build status, including any failed stages`,
          },
        },
      ],
    })
  );

  server.prompt(
    "Work on Item",
    "Set session context for a work item and begin working on it.",
    {
      project: z.string().describe("The project name or ID"),
      workItemId: z.string().describe("The work item ID to work on"),
    },
    ({ project, workItemId }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: String.raw`
# Task: Work on Item #${workItemId}

First, use the '${SESSION_TOOLS.set_context}' tool to establish session context:
- project: "${project}"
- workItemId: ${workItemId}
- taskType: "work-item"

Then provide information about the work item:
1. Get the work item details using 'wit_get_work_item' with expand: "relations"
2. List any comments using 'wit_list_work_item_comments'
3. Provide a summary including title, state, assigned to, and any linked PRs or child items`,
          },
        },
      ],
    })
  );
}

export { configurePrompts };
