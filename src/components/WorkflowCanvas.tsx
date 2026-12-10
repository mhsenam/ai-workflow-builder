"use client";

import { useCallback, useRef, useState } from "react";
import ReactFlow, {
  Background,
  Controls,
  MiniMap,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
  Handle,
  Position,
} from "reactflow";
import "reactflow/dist/style.css";
import { EXAMPLES } from "@/lib/examples";
import { TRANSFORM_OPERATIONS, wouldCreateCycle } from "@/lib/engine";
import type { NodeKind, NodeStatus, RunEvent, Workflow, WorkflowNode } from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Node data                                                           */
/* ------------------------------------------------------------------ */

export interface FlowNodeData {
  kind: NodeKind;
  label: string;
  config: Record<string, string>;
  status: NodeStatus;
  output: string;
  error: string;
  onConfigChange: (nodeId: string, key: string, value: string) => void;
  onLabelChange: (nodeId: string, label: string) => void;
}

type FlowNode = Node<FlowNodeData>;

const STATUS_LABELS: Record<NodeStatus, string> = {
  idle: "Idle",
  queued: "Queued",
  running: "Running",
  done: "Done",
  error: "Error",
};

function StatusDot({ status }: { status: NodeStatus }) {
  return <span className={`status-dot ${status}`}>{STATUS_LABELS[status]}</span>;
}

function NodeShell({
  id,
  data,
  kindLabel,
  children,
}: {
  id: string;
  data: FlowNodeData;
  kindLabel: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flow-node">
      <Handle type="target" position={Position.Left} />
      <div className="node-head">
        <span className="node-kind">{kindLabel}</span>
        <StatusDot status={data.status} />
      </div>
      <input
        className="nodrag"
        aria-label="Node label"
        value={data.label}
        onChange={(e) => data.onLabelChange(id, e.target.value)}
        style={{ border: "none", padding: 0, fontWeight: 600, marginBottom: 4 }}
      />
      {children}
      {data.error ? <div className="node-error">{data.error}</div> : null}
      {data.output ? <div className="node-output">{data.output}</div> : null}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function PromptNode(props: NodeProps<FlowNodeData>) {
  const { id, data } = props;
  return (
    <NodeShell id={id} data={data} kindLabel="Prompt / LLM">
      <label htmlFor={`${id}-prompt`}>Prompt</label>
      <textarea
        id={`${id}-prompt`}
        className="nodrag"
        value={data.config.prompt ?? ""}
        placeholder="e.g. Summarise the following text."
        onChange={(e) => data.onConfigChange(id, "prompt", e.target.value)}
      />
      <label htmlFor={`${id}-input`}>Starting text (optional)</label>
      <textarea
        id={`${id}-input`}
        className="nodrag"
        value={data.config.inputText ?? ""}
        placeholder="Text this node starts with. Leave empty to use only upstream input."
        onChange={(e) => data.onConfigChange(id, "inputText", e.target.value)}
      />
    </NodeShell>
  );
}

function TransformNode(props: NodeProps<FlowNodeData>) {
  const { id, data } = props;
  return (
    <NodeShell id={id} data={data} kindLabel="Text transform">
      <label htmlFor={`${id}-op`}>Operation</label>
      <select
        id={`${id}-op`}
        className="nodrag"
        value={data.config.operation ?? "summarize"}
        onChange={(e) => data.onConfigChange(id, "operation", e.target.value)}
      >
        {TRANSFORM_OPERATIONS.map((op) => (
          <option key={op.value} value={op.value}>
            {op.label}
          </option>
        ))}
      </select>
    </NodeShell>
  );
}

function OutputNode(props: NodeProps<FlowNodeData>) {
  const { data } = props;
  return (
    <NodeShell id={props.id} data={data} kindLabel="Output">
      <div style={{ fontSize: 12, color: "#5b6470" }}>
        Shows the final text of whatever connects into it.
      </div>
    </NodeShell>
  );
}

const nodeTypes = {
  prompt: PromptNode,
  transform: TransformNode,
  output: OutputNode,
};

/* ------------------------------------------------------------------ */
/* Canvas                                                              */
/* ------------------------------------------------------------------ */

const DEFAULT_CONFIG: Record<NodeKind, Record<string, string>> = {
  prompt: { prompt: "Summarise the following text.", inputText: "" },
  transform: { operation: "summarize" },
  output: {},
};

const KIND_LABEL: Record<NodeKind, string> = {
  prompt: "Prompt",
  transform: "Transform",
  output: "Output",
};

export default function WorkflowCanvas() {
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNodeData>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState("");
  const [finalOutput, setFinalOutput] = useState("");
  const [loadedExample, setLoadedExample] = useState("");
  const flowRef = useRef<ReactFlowInstance | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const counterRef = useRef(0);

  const updateConfig = useCallback((nodeId: string, key: string, value: string) => {
    setNodes((ns) =>
      ns.map((n) =>
        n.id === nodeId
          ? { ...n, data: { ...n.data, config: { ...n.data.config, [key]: value } } }
          : n,
      ),
    );
  }, [setNodes]);

  const updateLabel = useCallback((nodeId: string, label: string) => {
    setNodes((ns) =>
      ns.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, label } } : n)),
    );
  }, [setNodes]);

  const toWorkflow = useCallback((ns: FlowNode[], es: Edge[]): Workflow => {
    const workflowNodes: WorkflowNode[] = ns.map((n) => ({
      id: n.id,
      kind: n.data.kind,
      label: n.data.label,
      config: n.data.config,
      position: n.position,
    }));
    return {
      nodes: workflowNodes,
      edges: es.map((e) => ({ id: e.id, source: e.source, target: e.target })),
    };
  }, []);

  const addNode = useCallback(
    (kind: NodeKind) => {
      counterRef.current += 1;
      const id = `${kind}-${Date.now()}-${counterRef.current}`;
      const offset = (nodes.length % 5) * 40;
      const node: FlowNode = {
        id,
        type: kind,
        position: { x: 60 + offset, y: 60 + nodes.length * 30 },
        data: {
          kind,
          label: `${KIND_LABEL[kind]} ${nodes.filter((n) => n.data.kind === kind).length + 1}`,
          config: { ...DEFAULT_CONFIG[kind] },
          status: "idle",
          output: "",
          error: "",
          onConfigChange: updateConfig,
          onLabelChange: updateLabel,
        },
      };
      setNodes((ns) => [...ns, node]);
      setRunError("");
      setLoadedExample("");
    },
    [nodes, setNodes, updateConfig, updateLabel],
  );

  const loadExample = useCallback(
    (exampleId: string) => {
      const example = EXAMPLES.find((e) => e.id === exampleId);
      if (!example) return;
      const flowNodes: FlowNode[] = example.workflow.nodes.map((n) => ({
        id: n.id,
        type: n.kind,
        position: n.position,
        data: {
          kind: n.kind,
          label: n.label,
          config: { ...n.config },
          status: "idle",
          output: "",
          error: "",
          onConfigChange: updateConfig,
          onLabelChange: updateLabel,
        },
      }));
      const flowEdges: Edge[] = example.workflow.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
      }));
      setNodes(flowNodes);
      setEdges(flowEdges);
      setFinalOutput("");
      setRunError("");
      setLoadedExample(example.name);
      window.setTimeout(() => flowRef.current?.fitView({ padding: 0.2 }), 50);
    },
    [setNodes, setEdges, updateConfig, updateLabel],
  );

  const clearCanvas = useCallback(() => {
    setNodes([]);
    setEdges([]);
    setFinalOutput("");
    setRunError("");
    setLoadedExample("");
  }, [setNodes, setEdges]);

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return;
      if (connection.source === connection.target) {
        setRunError("A node cannot connect to itself.");
        return;
      }
      if (edges.some((e) => e.source === connection.source && e.target === connection.target)) {
        setRunError("Those two nodes are already connected.");
        return;
      }
      if (wouldCreateCycle(toWorkflow(nodes, edges), connection.source, connection.target)) {
        setRunError(
          "That connection would create a cycle — workflows must flow in one direction.",
        );
        return;
      }
      setRunError("");
      setEdges((es) => addEdge(connection, es));
    },
    [edges, nodes, setEdges, toWorkflow],
  );

  const setNodeStatus = useCallback(
    (nodeId: string, patch: Partial<Pick<FlowNodeData, "status" | "output" | "error">>) => {
      setNodes((ns) =>
        ns.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n)),
      );
    },
    [setNodes],
  );

  const runWorkflow = useCallback(() => {
    if (nodes.length === 0) {
      setRunError("The canvas is empty — add a node or load an example first.");
      return;
    }
    if (running) return;
    wsRef.current?.close();

    setRunning(true);
    setRunError("");
    setFinalOutput("");
    setNodes((ns) =>
      ns.map((n) => ({ ...n, data: { ...n.data, status: "queued", output: "", error: "" } })),
    );

    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${protocol}://${window.location.host}/api/ws`);
    wsRef.current = ws;
    let finished = false;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "run", workflow: toWorkflow(nodes, edges) }));
    };

    ws.onmessage = (event) => {
      let msg: RunEvent;
      try {
        msg = JSON.parse(event.data as string) as RunEvent;
      } catch {
        return;
      }
      switch (msg.type) {
        case "node-status":
          setNodeStatus(msg.nodeId, { status: msg.status });
          break;
        case "node-output":
          setNodeStatus(msg.nodeId, { output: msg.output });
          break;
        case "node-error":
          setNodeStatus(msg.nodeId, { error: msg.error, status: "error" });
          break;
        case "run-done":
          finished = true;
          setRunning(false);
          setFinalOutput(msg.finalOutput);
          ws.close();
          break;
        case "run-error":
          finished = true;
          setRunning(false);
          setRunError(msg.error);
          ws.close();
          break;
        default:
          break;
      }
    };

    ws.onerror = () => {
      if (!finished) {
        setRunning(false);
        setRunError(
          "Could not reach the run server (WebSocket /api/ws). Is the dev server running?",
        );
      }
    };

    ws.onclose = () => {
      if (!finished) {
        setRunning(false);
        setRunError("The run connection closed before the workflow finished.");
      }
    };
  }, [nodes, edges, running, setNodes, setNodeStatus, toWorkflow]);

  return (
    <>
      <div className="toolbar">
        <span className="label">Add node</span>
        <div className="group">
          <button type="button" onClick={() => addNode("prompt")} disabled={running}>
            + Prompt / LLM
          </button>
          <button type="button" onClick={() => addNode("transform")} disabled={running}>
            + Transform
          </button>
          <button type="button" onClick={() => addNode("output")} disabled={running}>
            + Output
          </button>
        </div>
        <div className="sep" />
        <span className="label">Examples</span>
        <div className="group">
          {EXAMPLES.map((ex) => (
            <button
              key={ex.id}
              type="button"
              title={ex.description}
              onClick={() => loadExample(ex.id)}
              disabled={running}
            >
              {ex.name}
            </button>
          ))}
        </div>
        <div className="sep" />
        <button type="button" className="danger" onClick={clearCanvas} disabled={running}>
          Clear
        </button>
        <button type="button" className="primary" onClick={runWorkflow} disabled={running}>
          {running ? "Running…" : "▶ Run workflow"}
        </button>
        <span className={`status-line ${running ? "running" : ""}`}>
          {running
            ? "Running — watch each node update…"
            : loadedExample
              ? `Loaded: ${loadedExample}`
              : nodes.length === 0
                ? "Empty canvas"
                : `${nodes.length} node${nodes.length === 1 ? "" : "s"}, ${edges.length} connection${edges.length === 1 ? "" : "s"}`}
        </span>
      </div>

      {runError ? <div className="banner error">{runError}</div> : null}
      {!runError && loadedExample ? (
        <div className="banner info">
          Example loaded: {EXAMPLES.find((e) => e.name === loadedExample)?.description}
        </div>
      ) : null}

      <div className="canvas-wrap">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onInit={(instance) => {
            flowRef.current = instance;
          }}
          nodeTypes={nodeTypes}
          fitView
          proOptions={{ hideAttribution: true }}
        >
          <Background />
          <Controls />
          <MiniMap />
        </ReactFlow>

        {nodes.length === 0 ? (
          <div className="empty-state">
            <div className="empty-card">
              <h2>Start with an example</h2>
              <p>
                Your canvas is empty. Load a prebuilt workflow with one click, then press
                Run — no API key needed, it runs in demo mode.
              </p>
              <div className="examples">
                {EXAMPLES.map((ex) => (
                  <button key={ex.id} type="button" onClick={() => loadExample(ex.id)}>
                    {ex.name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className="final-output">
        <h2>Final output</h2>
        {finalOutput ? (
          <pre>{finalOutput}</pre>
        ) : (
          <p className="placeholder">
            {running
              ? "Running… the final result will appear here."
              : "Nothing yet — run a workflow to see its final output here."}
          </p>
        )}
      </div>
    </>
  );
}
