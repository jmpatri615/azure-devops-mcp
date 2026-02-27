// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { SessionContext } from "../../src/shared/session-context";

jest.mock("../../src/logger.js", () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  },
}));

describe("SessionContext", () => {
  describe("basic state management", () => {
    it("starts with no context", () => {
      const ctx = new SessionContext("warn");
      expect(ctx.hasContext()).toBe(false);
      expect(ctx.get().setAt).toBeUndefined();
    });

    it("sets context and marks as having context", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ project: "TestProject", pullRequestId: 1025 });
      expect(ctx.hasContext()).toBe(true);
      expect(ctx.get().project).toBe("TestProject");
      expect(ctx.get().pullRequestId).toBe(1025);
    });

    it("merges context on subsequent set calls", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ project: "TestProject" });
      ctx.set({ pullRequestId: 1025 });
      expect(ctx.get().project).toBe("TestProject");
      expect(ctx.get().pullRequestId).toBe(1025);
    });

    it("clears context", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ project: "TestProject", pullRequestId: 1025 });
      ctx.clear();
      expect(ctx.hasContext()).toBe(false);
      expect(ctx.get().project).toBeUndefined();
    });

    it("returns the guard rail mode", () => {
      expect(new SessionContext("warn").getMode()).toBe("warn");
      expect(new SessionContext("strict").getMode()).toBe("strict");
      expect(new SessionContext("off").getMode()).toBe("off");
    });
  });

  describe("validatePullRequest", () => {
    it("returns consistent when mode is off", () => {
      const ctx = new SessionContext("off");
      ctx.set({ pullRequestId: 100 });
      const result = ctx.validatePullRequest(999);
      expect(result.isConsistent).toBe(true);
      expect(result.warning).toBeUndefined();
    });

    it("returns consistent when no context is set", () => {
      const ctx = new SessionContext("warn");
      const result = ctx.validatePullRequest(100);
      expect(result.isConsistent).toBe(true);
    });

    it("returns consistent when no PR in context", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ project: "TestProject" });
      const result = ctx.validatePullRequest(100);
      expect(result.isConsistent).toBe(true);
    });

    it("returns consistent when PR matches", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ pullRequestId: 100 });
      const result = ctx.validatePullRequest(100);
      expect(result.isConsistent).toBe(true);
      expect(result.warning).toBeUndefined();
    });

    it("returns warning in warn mode when PR does not match", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ pullRequestId: 100 });
      const result = ctx.validatePullRequest(999);
      expect(result.isConsistent).toBe(true); // still consistent in warn mode
      expect(result.warning).toContain("999");
      expect(result.warning).toContain("100");
    });

    it("returns inconsistent in strict mode when PR does not match", () => {
      const ctx = new SessionContext("strict");
      ctx.set({ pullRequestId: 100 });
      const result = ctx.validatePullRequest(999);
      expect(result.isConsistent).toBe(false);
      expect(result.warning).toContain("999");
    });
  });

  describe("validateRepository", () => {
    it("returns consistent when repo matches by ID", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ repositoryId: "abc-123" });
      const result = ctx.validateRepository("abc-123");
      expect(result.isConsistent).toBe(true);
    });

    it("returns consistent when repo matches by name (case-insensitive)", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ repositoryName: "MyRepo" });
      const result = ctx.validateRepository("myrepo");
      expect(result.isConsistent).toBe(true);
    });

    it("returns warning in warn mode when repo does not match", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ repositoryName: "MyRepo", repositoryId: "abc-123" });
      const result = ctx.validateRepository("other-repo");
      expect(result.isConsistent).toBe(true);
      expect(result.warning).toContain("other-repo");
    });
  });

  describe("validateBranch", () => {
    it("returns consistent when branch matches source (with refs/heads/ prefix)", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ sourceBranch: "refs/heads/feature/test" });
      const result = ctx.validateBranch("refs/heads/feature/test");
      expect(result.isConsistent).toBe(true);
    });

    it("returns consistent when branch matches target (without prefix)", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ targetBranch: "refs/heads/main" });
      const result = ctx.validateBranch("main");
      expect(result.isConsistent).toBe(true);
    });

    it("returns warning when branch does not match", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ sourceBranch: "refs/heads/feature/test", targetBranch: "refs/heads/main" });
      const result = ctx.validateBranch("develop");
      expect(result.isConsistent).toBe(true);
      expect(result.warning).toContain("develop");
    });
  });

  describe("validateWorkItem", () => {
    it("returns consistent when work item is in context list", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ workItemIds: [100, 200, 300] });
      const result = ctx.validateWorkItem(200);
      expect(result.isConsistent).toBe(true);
    });

    it("returns warning when work item is not in context list", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ workItemIds: [100, 200, 300] });
      const result = ctx.validateWorkItem(999);
      expect(result.isConsistent).toBe(true);
      expect(result.warning).toContain("999");
      expect(result.warning).toContain("100");
    });

    it("returns consistent when no work items in context", () => {
      const ctx = new SessionContext("warn");
      ctx.set({ project: "TestProject" });
      const result = ctx.validateWorkItem(999);
      expect(result.isConsistent).toBe(true);
    });
  });

  describe("wrapResponse", () => {
    it("returns original response when validation is consistent without warning", () => {
      const ctx = new SessionContext("warn");
      const response = { content: [{ type: "text", text: "result" }] };
      const result = ctx.wrapResponse(response, { isConsistent: true });
      expect(result).toBe(response);
    });

    it("prepends warning in warn mode", () => {
      const ctx = new SessionContext("warn");
      const response = { content: [{ type: "text", text: "result" }] };
      const result = ctx.wrapResponse(response, { isConsistent: true, warning: "Mismatch detected" });
      expect(result.content[0].text).toContain("⚠️ Context warning");
      expect(result.content[0].text).toContain("Mismatch detected");
      expect(result.content[0].text).toContain("result");
    });

    it("returns error response in strict mode", () => {
      const ctx = new SessionContext("strict");
      const response = { content: [{ type: "text", text: "result" }] };
      const result = ctx.wrapResponse(response, { isConsistent: false, warning: "Mismatch detected" });
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Blocked");
      expect(result.content[0].text).toContain("Mismatch detected");
    });
  });
});
