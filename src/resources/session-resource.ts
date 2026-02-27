// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SessionContext } from "../shared/session-context.js";

function configureSessionResource(server: McpServer, sessionContext: SessionContext): void {
  server.resource(
    "Session Context",
    "session://context",
    { description: "Current session context for agent guard rails. Contains resolved project, repository, PR, branch, and work item information." },
    () => {
      const ctx = sessionContext.get();
      const hasContext = sessionContext.hasContext();

      return {
        contents: [
          {
            uri: "session://context",
            mimeType: "application/json",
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
    }
  );
}

export { configureSessionResource };
