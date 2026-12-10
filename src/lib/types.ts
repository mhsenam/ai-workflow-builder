export type NodeKind = "prompt" | "transform" | "output";

export type NodeStatus = "idle" | "queued" | "running" | "done" | "error";

export interface WorkflowNode {
  id: string;
  kind: NodeKind;
  /** Display label, e.g. "Summarise" */
  label: string;
  /** Kind-specific settings. Prompt node: { prompt, model }. Transform node: { operation }. Output node: {} */
  config: Record<string, string>;
  position: { x: number; y: number };
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
}

export interface Workflow {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

/** One node's result after execution. */
export interface NodeResult {
  nodeId: string;
  output: string;
  status: NodeStatus;
}

/** Events streamed from the server to the client over the WebSocket while a run is in progress. */
export type RunEvent =
  | { type: "run-started"; order: string[] }
  | { type: "node-status"; nodeId: string; status: NodeStatus }
  | { type: "node-output"; nodeId: string; output: string }
  | { type: "node-error"; nodeId: string; error: string }
  | { type: "run-done"; finalOutput: string }
  | { type: "run-error"; error: string };
