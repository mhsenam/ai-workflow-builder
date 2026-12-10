/**
 * Custom server: Next.js + a WebSocket endpoint at /api/ws.
 *
 * The browser connects to ws(s)://<host>/api/ws and sends:
 *   { "type": "run", "workflow": { "nodes": [...], "edges": [...] } }
 *
 * The server validates the workflow, runs nodes in topological order, and
 * streams RunEvent messages back (node status, per-node output, done/error).
 * A small delay between nodes makes progress visible in the UI; it is not
 * part of the execution semantics.
 */
import { createServer } from "node:http";
import { parse } from "node:url";
import next from "next";
import { WebSocketServer } from "ws";
import { executeNode, topologicalSort } from "./src/lib/engine";
import type { Workflow } from "./src/lib/types";

const port = parseInt(process.env.PORT ?? "3000", 10);
const dev = process.env.NODE_ENV !== "production";
const app = next({ dev });
const handle = app.getRequestHandler();

const NODE_DELAY_MS = 350;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  await app.prepare();

  const server = createServer((req, res) => {
    const parsed = parse(req.url ?? "/", true);
    void handle(req, res, parsed);
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const { pathname } = parse(req.url ?? "", true);
    if (pathname !== "/api/ws") {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });

  wss.on("connection", (ws) => {
    ws.on("message", async (raw) => {
    let msg: unknown;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      ws.send(JSON.stringify({ type: "run-error", error: "Message was not valid JSON." }));
      return;
    }
    if (
      typeof msg !== "object" ||
      msg === null ||
      (msg as { type?: unknown }).type !== "run" ||
      typeof (msg as { workflow?: unknown }).workflow !== "object"
    ) {
      ws.send(
        JSON.stringify({ type: "run-error", error: 'Expected { "type": "run", "workflow": {...} }.' }),
      );
      return;
    }

    const workflow = (msg as { workflow: Workflow }).workflow;

    let order: string[];
    try {
      order = topologicalSort(workflow);
    } catch (err) {
      ws.send(
        JSON.stringify({
          type: "run-error",
          error: err instanceof Error ? err.message : "Invalid workflow.",
        }),
      );
      return;
    }

    if (order.length === 0) {
      ws.send(
        JSON.stringify({
          type: "run-error",
          error: "The canvas is empty — add a node or load an example first.",
        }),
      );
      return;
    }

    ws.send(JSON.stringify({ type: "run-started", order }));

    // Run node-by-node so progress streams. `runWorkflow` in the engine is
    // the pure single-shot version of the same logic, used by the tests.
    const byId = new Map(workflow.nodes.map((n) => [n.id, n]));
    const upstream = new Map<string, string[]>();
    for (const node of workflow.nodes) upstream.set(node.id, []);
    for (const edge of workflow.edges) upstream.get(edge.target)?.push(edge.source);

    const outputs = new Map<string, string>();

    for (const id of order) {
      const node = byId.get(id)!;
      ws.send(JSON.stringify({ type: "node-status", nodeId: id, status: "running" }));
      await sleep(NODE_DELAY_MS);
      const inputs = (upstream.get(id) ?? []).map((src) => outputs.get(src) ?? "");
      try {
        const output = executeNode(node, inputs);
        outputs.set(id, output);
        ws.send(JSON.stringify({ type: "node-status", nodeId: id, status: "done" }));
        ws.send(JSON.stringify({ type: "node-output", nodeId: id, output }));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        ws.send(JSON.stringify({ type: "node-status", nodeId: id, status: "error" }));
        ws.send(JSON.stringify({ type: "node-error", nodeId: id, error: message }));
        ws.send(
          JSON.stringify({
            type: "run-error",
            error: `Node "${node.label}" failed: ${message}`,
          }),
        );
        return;
      }
    }

    const outputNodes = workflow.nodes.filter((n) => n.kind === "output");
    const finalOutput =
      outputNodes.length > 0
        ? outputNodes.map((n) => outputs.get(n.id) ?? "").filter(Boolean).join("\n\n")
        : (outputs.get(order[order.length - 1]) ?? "");
    ws.send(JSON.stringify({ type: "run-done", finalOutput }));
  });

  ws.on("error", (err) => console.error("WebSocket error:", err));
});

  server.listen(port, () => {
    console.log(`> Ready on http://localhost:${port} (WebSocket: ws://localhost:${port}/api/ws)`);
  });
}

main().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
