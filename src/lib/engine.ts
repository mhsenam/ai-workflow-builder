import { mockComplete, excerpt } from "./mockLlm";
import type { NodeResult, Workflow, WorkflowNode } from "./types";

export class WorkflowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkflowError";
  }
}

/**
 * Topological order of node ids (Kahn's algorithm).
 * Throws WorkflowError on an unknown node reference or a cycle, naming the
 * nodes involved so the UI can show a useful message.
 */
export function topologicalSort(workflow: Workflow): string[] {
  const ids = new Set(workflow.nodes.map((n) => n.id));

  for (const edge of workflow.edges) {
    if (!ids.has(edge.source)) {
      throw new WorkflowError(`Edge "${edge.id}" refers to unknown source node "${edge.source}".`);
    }
    if (!ids.has(edge.target)) {
      throw new WorkflowError(`Edge "${edge.id}" refers to unknown target node "${edge.target}".`);
    }
    if (edge.source === edge.target) {
      throw new WorkflowError(`Node "${edge.source}" is connected to itself.`);
    }
  }

  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const node of workflow.nodes) {
    inDegree.set(node.id, 0);
    outgoing.set(node.id, []);
  }
  for (const edge of workflow.edges) {
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    outgoing.get(edge.source)!.push(edge.target);
  }

  const queue = workflow.nodes.filter((n) => inDegree.get(n.id) === 0).map((n) => n.id);
  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    for (const next of outgoing.get(id) ?? []) {
      const remaining = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }

  if (order.length !== workflow.nodes.length) {
    const cycle = findCycle(workflow);
    throw new WorkflowError(
      `Cycle detected: ${cycle.join(" → ")}. Remove one of the connections to break the cycle.`,
    );
  }
  return order;
}

/** DFS-based cycle finder used to name the nodes in a cycle error. */
export function findCycle(workflow: Workflow): string[] {
  const outgoing = new Map<string, string[]>();
  for (const node of workflow.nodes) outgoing.set(node.id, []);
  for (const edge of workflow.edges) outgoing.get(edge.source)?.push(edge.target);

  const state = new Map<string, "white" | "gray" | "black">();
  const stack: string[] = [];

  const visit = (id: string): string[] | null => {
    state.set(id, "gray");
    stack.push(id);
    for (const next of outgoing.get(id) ?? []) {
      if (state.get(next) === "gray") {
        const start = stack.indexOf(next);
        return [...stack.slice(start), next];
      }
      if (state.get(next) !== "black") {
        const found = visit(next);
        if (found) return found;
      }
    }
    stack.pop();
    state.set(id, "black");
    return null;
  };

  for (const node of workflow.nodes) {
    if (state.get(node.id) !== "black") {
      const found = visit(node.id);
      if (found) return found;
    }
  }
  return [];
}

/** True when adding an edge source → target would create a cycle. */
export function wouldCreateCycle(workflow: Workflow, source: string, target: string): boolean {
  try {
    topologicalSort({
      nodes: workflow.nodes,
      edges: [...workflow.edges, { id: "__preview__", source, target }],
    });
    return false;
  } catch (err) {
    return err instanceof WorkflowError && /Cycle|itself/.test(err.message);
  }
}

export type TransformOperation = "uppercase" | "lowercase" | "summarize" | "translate" | "trim";

export const TRANSFORM_OPERATIONS: { value: TransformOperation; label: string }[] = [
  { value: "summarize", label: "Summarise (first sentences)" },
  { value: "uppercase", label: "UPPERCASE" },
  { value: "lowercase", label: "lowercase" },
  { value: "translate", label: "Translate (mock, to Spanish)" },
  { value: "trim", label: "Trim whitespace" },
];

/**
 * Execute one node. `inputs` are the outputs of its upstream nodes, in edge
 * order. Pure and synchronous — the server adds the streaming delays.
 */
export function executeNode(node: WorkflowNode, inputs: string[]): string {
  const input = inputs.filter((i) => i.length > 0).join("\n");

  switch (node.kind) {
    case "prompt": {
      const prompt = (node.config.prompt ?? "").trim();
      if (!prompt) {
        throw new WorkflowError(`Prompt node "${node.label}" has no prompt. Add one and run again.`);
      }
      // A prompt node can also carry its own starting text in `inputText`.
      const seed = (node.config.inputText ?? "").trim();
      const combined = [seed, input].filter(Boolean).join("\n");
      return mockComplete(prompt, combined, { targetLang: node.config.targetLang });
    }
    case "transform": {
      const op = (node.config.operation ?? "summarize") as TransformOperation;
      if (!input) {
        throw new WorkflowError(
          `Transform node "${node.label}" received no input. Connect an upstream node first.`,
        );
      }
      switch (op) {
        case "uppercase":
          return input.toUpperCase();
        case "lowercase":
          return input.toLowerCase();
        case "summarize":
          return mockComplete("summarise this text", input);
        case "translate":
          return mockComplete("translate this text to spanish", input);
        case "trim":
          return input.trim();
        default:
          throw new WorkflowError(`Transform node "${node.label}" has unknown operation "${op}".`);
      }
    }
    case "output": {
      if (!input) {
        throw new WorkflowError(
          `Output node "${node.label}" received no input. Connect an upstream node first.`,
        );
      }
      return input;
    }
    default:
      throw new WorkflowError(`Unknown node kind "${(node as WorkflowNode).kind}".`);
  }
}

/**
 * Run a whole workflow synchronously (used by tests and the no-WebSocket
 * fallback). Returns results in execution order. Stops at the first failure
 * and reports the node that failed.
 */
export function runWorkflow(workflow: Workflow): { results: NodeResult[]; finalOutput: string } {
  const order = topologicalSort(workflow);
  const byId = new Map(workflow.nodes.map((n) => [n.id, n]));
  const upstream = new Map<string, string[]>();
  for (const node of workflow.nodes) upstream.set(node.id, []);
  for (const edge of workflow.edges) upstream.get(edge.target)!.push(edge.source);

  const outputs = new Map<string, string>();
  const results: NodeResult[] = [];

  for (const id of order) {
    const node = byId.get(id)!;
    const inputs = (upstream.get(id) ?? []).map((src) => outputs.get(src) ?? "");
    try {
      const output = executeNode(node, inputs);
      outputs.set(id, output);
      results.push({ nodeId: id, output, status: "done" });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      results.push({ nodeId: id, output: "", status: "error" });
      throw new WorkflowError(`Node "${node.label}" failed: ${message}`);
    }
  }

  const outputNodes = workflow.nodes.filter((n) => n.kind === "output");
  const finalOutput =
    outputNodes.length > 0
      ? outputNodes.map((n) => outputs.get(n.id) ?? "").filter(Boolean).join("\n\n")
      : (outputs.get(order[order.length - 1]) ?? "");

  return { results, finalOutput };
}

/** Short human-readable summary of a node's output for list views. */
export function summarizeOutput(output: string): string {
  return excerpt(output, 18);
}
