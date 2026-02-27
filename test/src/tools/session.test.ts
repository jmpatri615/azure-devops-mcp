// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { describe, expect, it, beforeEach } from "@jest/globals";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebApi } from "azure-devops-node-api";
import { configureSessionTools, SESSION_TOOLS } from "../../../src/tools/session";
import { SessionContext } from "../../../src/shared/session-context";

jest.mock("../../../src/logger.js", () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  },
}));

type TokenProviderMock = () => Promise<string>;
type ConnectionProviderMock = () => Promise<WebApi>;

describe("configureSessionTools", () => {
  let server: McpServer;
  let tokenProvider: TokenProviderMock;
  let connectionProvider: ConnectionProviderMock;
  let sessionContext: SessionContext;
  let mockConnection: {
    getGitApi: jest.Mock;
    getWorkItemTrackingApi: jest.Mock;
    getBuildApi: jest.Mock;
  };

  beforeEach(() => {
    server = { tool: jest.fn() } as unknown as McpServer;
    tokenProvider = jest.fn();
    sessionContext = new SessionContext("warn");
    mockConnection = {
      getGitApi: jest.fn(),
      getWorkItemTrackingApi: jest.fn(),
      getBuildApi: jest.fn(),
    };
    connectionProvider = jest.fn().mockResolvedValue(mockConnection);
  });

  describe("tool registration", () => {
    it("registers all session tools", () => {
      configureSessionTools(server, tokenProvider, connectionProvider, sessionContext);
      expect(server.tool as jest.Mock).toHaveBeenCalledTimes(3);

      const toolNames = (server.tool as jest.Mock).mock.calls.map(([name]: [string]) => name);
      expect(toolNames).toContain(SESSION_TOOLS.set_context);
      expect(toolNames).toContain(SESSION_TOOLS.get_context);
      expect(toolNames).toContain(SESSION_TOOLS.clear_context);
    });
  });

  describe("session_get_context", () => {
    it("returns empty context when no context is set", async () => {
      configureSessionTools(server, tokenProvider, connectionProvider, sessionContext);
      const call = (server.tool as jest.Mock).mock.calls.find(([name]: [string]) => name === SESSION_TOOLS.get_context);
      if (!call) throw new Error("session_get_context tool not registered");
      const handler = call[call.length - 1];

      const result = await handler({});
      const parsed = JSON.parse(result.content[0].text);

      expect(parsed.hasContext).toBe(false);
      expect(parsed.guardRailMode).toBe("warn");
      expect(parsed.context).toBeNull();
    });

    it("returns context after it is set", async () => {
      sessionContext.set({ project: "TestProject", pullRequestId: 100 });

      configureSessionTools(server, tokenProvider, connectionProvider, sessionContext);
      const call = (server.tool as jest.Mock).mock.calls.find(([name]: [string]) => name === SESSION_TOOLS.get_context);
      if (!call) throw new Error("session_get_context tool not registered");
      const handler = call[call.length - 1];

      const result = await handler({});
      const parsed = JSON.parse(result.content[0].text);

      expect(parsed.hasContext).toBe(true);
      expect(parsed.context.project).toBe("TestProject");
      expect(parsed.context.pullRequestId).toBe(100);
    });
  });

  describe("session_clear_context", () => {
    it("clears the session context", async () => {
      sessionContext.set({ project: "TestProject", pullRequestId: 100 });

      configureSessionTools(server, tokenProvider, connectionProvider, sessionContext);
      const call = (server.tool as jest.Mock).mock.calls.find(([name]: [string]) => name === SESSION_TOOLS.clear_context);
      if (!call) throw new Error("session_clear_context tool not registered");
      const handler = call[call.length - 1];

      await handler({});

      expect(sessionContext.hasContext()).toBe(false);
    });
  });

  describe("session_set_context with PR", () => {
    it("sets context and auto-resolves PR details", async () => {
      const mockGitApi = {
        getPullRequest: jest.fn().mockResolvedValue({
          pullRequestId: 1025,
          repository: {
            id: "repo-id-123",
            name: "my-repo",
            project: { name: "TestProject", id: "proj-id" },
          },
          sourceRefName: "refs/heads/feature/branch",
          targetRefName: "refs/heads/main",
          workItemRefs: [{ id: "100" }, { id: "200" }],
        }),
      };
      mockConnection.getGitApi.mockResolvedValue(mockGitApi);

      configureSessionTools(server, tokenProvider, connectionProvider, sessionContext);
      const call = (server.tool as jest.Mock).mock.calls.find(([name]: [string]) => name === SESSION_TOOLS.set_context);
      if (!call) throw new Error("session_set_context tool not registered");
      const handler = call[call.length - 1];

      const result = await handler({
        project: "TestProject",
        pullRequestId: 1025,
        repositoryId: "repo-id-123",
        taskType: "pr-review",
      });

      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.context.pullRequestId).toBe(1025);
      expect(parsed.context.repositoryId).toBe("repo-id-123");
      expect(parsed.context.repositoryName).toBe("my-repo");
      expect(parsed.context.sourceBranch).toBe("refs/heads/feature/branch");
      expect(parsed.context.targetBranch).toBe("refs/heads/main");
      expect(parsed.context.workItemIds).toEqual([100, 200]);
    });
  });

  describe("session_set_context with work item", () => {
    it("sets context and auto-resolves work item details", async () => {
      const mockWorkItemApi = {
        getWorkItem: jest.fn().mockResolvedValue({
          id: 500,
          fields: { "System.TeamProject": "TestProject" },
          relations: [],
        }),
      };
      mockConnection.getWorkItemTrackingApi.mockResolvedValue(mockWorkItemApi);

      configureSessionTools(server, tokenProvider, connectionProvider, sessionContext);
      const call = (server.tool as jest.Mock).mock.calls.find(([name]: [string]) => name === SESSION_TOOLS.set_context);
      if (!call) throw new Error("session_set_context tool not registered");
      const handler = call[call.length - 1];

      const result = await handler({
        project: "TestProject",
        workItemId: 500,
        taskType: "work-item",
      });

      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.context.workItemIds).toEqual([500]);
      expect(parsed.context.project).toBe("TestProject");
    });
  });

  describe("session_set_context with build", () => {
    it("sets context and auto-resolves build details", async () => {
      const mockBuildApi = {
        getBuild: jest.fn().mockResolvedValue({
          id: 42,
          definition: { id: 10 },
          repository: { id: "repo-id", name: "my-repo" },
          sourceBranch: "refs/heads/main",
          project: { name: "TestProject" },
        }),
        getBuildWorkItemsRefs: jest.fn().mockResolvedValue([{ id: "300" }]),
      };
      mockConnection.getBuildApi.mockResolvedValue(mockBuildApi);

      configureSessionTools(server, tokenProvider, connectionProvider, sessionContext);
      const call = (server.tool as jest.Mock).mock.calls.find(([name]: [string]) => name === SESSION_TOOLS.set_context);
      if (!call) throw new Error("session_set_context tool not registered");
      const handler = call[call.length - 1];

      const result = await handler({
        project: "TestProject",
        buildId: 42,
        taskType: "pipeline-monitor",
      });

      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.context.buildId).toBe(42);
      expect(parsed.context.pipelineId).toBe(10);
      expect(parsed.context.repositoryName).toBe("my-repo");
      expect(parsed.context.workItemIds).toEqual([300]);
    });
  });
});
