// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { logger } from "../logger.js";

export type GuardRailMode = "off" | "warn" | "strict";

export interface SessionContextData {
  taskType?: "pr-review" | "pipeline-monitor" | "work-item" | "general";

  project?: string;
  repositoryId?: string;
  repositoryName?: string;
  pullRequestId?: number;
  sourceBranch?: string;
  targetBranch?: string;
  workItemIds?: number[];
  pipelineId?: number;
  buildId?: number;

  setAt?: Date;
}

export interface ValidationResult {
  isConsistent: boolean;
  warning?: string;
}

export interface ToolResponse {
  [key: string]: unknown;
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

const CONSISTENT: ValidationResult = { isConsistent: true };

export class SessionContext {
  private context: SessionContextData = {};
  private mode: GuardRailMode;

  constructor(mode: GuardRailMode = "warn") {
    this.mode = mode;
  }

  set(data: Partial<SessionContextData>): void {
    this.context = { ...this.context, ...data, setAt: new Date() };
    logger.info("Session context updated", { context: this.context });
  }

  get(): SessionContextData {
    return { ...this.context };
  }

  clear(): void {
    this.context = {};
    logger.info("Session context cleared");
  }

  hasContext(): boolean {
    return this.context.setAt !== undefined;
  }

  getMode(): GuardRailMode {
    return this.mode;
  }

  validateRepository(repoIdOrName: string): ValidationResult {
    if (this.mode === "off" || !this.hasContext()) return CONSISTENT;

    const ctxRepoId = this.context.repositoryId;
    const ctxRepoName = this.context.repositoryName;

    if (!ctxRepoId && !ctxRepoName) return CONSISTENT;

    const matches = repoIdOrName === ctxRepoId || repoIdOrName.toLowerCase() === ctxRepoName?.toLowerCase();
    if (matches) return CONSISTENT;

    const warning = `Repository '${repoIdOrName}' does not match session context repository '${ctxRepoName ?? ctxRepoId}'.`;
    return this.buildValidationResult(warning);
  }

  validateBranch(branchName: string): ValidationResult {
    if (this.mode === "off" || !this.hasContext()) return CONSISTENT;

    const ctxSource = this.context.sourceBranch;
    const ctxTarget = this.context.targetBranch;

    if (!ctxSource && !ctxTarget) return CONSISTENT;

    const normalizedBranch = branchName.replace(/^refs\/heads\//, "");
    const normalizedSource = ctxSource?.replace(/^refs\/heads\//, "");
    const normalizedTarget = ctxTarget?.replace(/^refs\/heads\//, "");

    const matches = normalizedBranch === normalizedSource || normalizedBranch === normalizedTarget;
    if (matches) return CONSISTENT;

    const warning = `Branch '${normalizedBranch}' does not match session context branches (source: '${normalizedSource ?? "N/A"}', target: '${normalizedTarget ?? "N/A"}').`;
    return this.buildValidationResult(warning);
  }

  validatePullRequest(prId: number): ValidationResult {
    if (this.mode === "off" || !this.hasContext()) return CONSISTENT;

    const ctxPrId = this.context.pullRequestId;
    if (ctxPrId === undefined) return CONSISTENT;

    if (prId === ctxPrId) return CONSISTENT;

    const warning = `Pull request ID ${prId} does not match session context PR ID ${ctxPrId}.`;
    return this.buildValidationResult(warning);
  }

  validateWorkItem(workItemId: number): ValidationResult {
    if (this.mode === "off" || !this.hasContext()) return CONSISTENT;

    const ctxWorkItemIds = this.context.workItemIds;
    if (!ctxWorkItemIds || ctxWorkItemIds.length === 0) return CONSISTENT;

    if (ctxWorkItemIds.includes(workItemId)) return CONSISTENT;

    const warning = `Work item ID ${workItemId} is not in session context work items [${ctxWorkItemIds.join(", ")}].`;
    return this.buildValidationResult(warning);
  }

  wrapResponse(response: ToolResponse, validation: ValidationResult): ToolResponse {
    if (!validation.warning) return response;

    // In strict mode, the caller should have already blocked — but just in case
    if (this.mode === "strict") {
      return {
        content: [
          {
            type: "text",
            text: `Blocked: ${validation.warning} Use session_clear_context to reset or session_set_context to change context.`,
          },
        ],
        isError: true,
      };
    }

    // In warn mode, prepend warning
    const warningText = `⚠️ Context warning: ${validation.warning}\n\n`;
    return {
      ...response,
      content: response.content.map((c, i) => (i === 0 ? { ...c, text: warningText + c.text } : c)),
    };
  }

  private buildValidationResult(warning: string): ValidationResult {
    if (this.mode === "strict") {
      return { isConsistent: false, warning };
    }
    // "warn" mode: mark as consistent (tool still executes) but include warning
    return { isConsistent: true, warning };
  }
}
