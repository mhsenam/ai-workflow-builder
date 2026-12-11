# ai-workflow-builder

This is a tiny n8n-style canvas in the browser — and yes, I built a mini version of the kind of thing I work with at my day job. Drag **Prompt / LLM**, **Text Transform**, and **Output** nodes onto a canvas, connect them with edges, press **Run**, and watch each node execute in topological order with live per-node status streamed over a WebSocket. It ships with three prebuilt example workflows, so it runs end-to-end with no API key at all.

![How it works](docs/architecture.svg)

## How it works

- **Canvas** (`src/components/WorkflowCanvas.tsx`) — React Flow with three custom node types. Nodes are editable inline (prompt text, starting text, transform operation). Connections are validated as you draw them: self-loops, duplicate edges, and cycle-creating edges get rejected with a clear message.
- **Execution** (`src/lib/engine.ts`) — pure functions. `topologicalSort` orders the nodes (Kahn's algorithm) and throws a `WorkflowError` naming the cycle when one exists. `executeNode` runs one node; `runWorkflow` runs a whole workflow (that's the one the tests use).
- **Server** (`server.ts`) — a small custom Next.js server that also hosts a WebSocket endpoint at `/api/ws`. On a `run` message it validates the workflow, then executes nodes one by one in topological order, streaming `node-status`, `node-output`, `node-error`, and `run-done` / `run-error` events. There's a short delay between nodes so you can actually see the progress — it's cosmetic, not part of the semantics.
- **Mock LLM** (`src/lib/mockLlm.ts`) — deterministic, plausible text derived from the input. It recognises summarise / translate / brainstorm / pick-best intents from the prompt and falls back to a generic response. Same prompt + input always gives the same output.

## Try it

```bash
npm install
cp .env.example .env   # optional — no key is required
npm run dev            # http://localhost:3000
npm test               # 21/21 passing
npm run typecheck
```

Click any example — **Summarise, then translate**, **Brainstorm, then pick best**, or **Summarise, then shout it** — then press **▶ Run workflow**. The header badge says "Demo mode: no API key needed" while no key is configured.

Good 60-second demo: load **Summarise, then translate**, press Run, and watch the per-node status dots flip `queued → running → done` while the summary appears in the first node and the Spanish version in the second. Then drag a Transform node onto the canvas, connect it after the translator, set it to UPPERCASE, and run again — the canvas is editable, not just a canned demo.

## One honest thing

The real LLM isn't wired up yet. `OPENAI_API_KEY` is accepted in `.env` but Prompt nodes always use the mock provider for now — `LLM_PROVIDER=openai` is reserved, not implemented. Wiring it up means adding a real `complete()` branch in `src/lib/engine.ts` behind that flag. Never commit a real key — `.env` is gitignored and `.env.example` has no secrets.

## How to add a new node type

1. **Type** — add the kind to `NodeKind` in `src/lib/types.ts`.
2. **Execute** — add a `case` in `executeNode` (`src/lib/engine.ts`); throw a `WorkflowError` with a human-readable message for bad config or missing input.
3. **Render** — add a custom node component in `src/components/WorkflowCanvas.tsx`, register it in `nodeTypes`, and add its default config/label to `DEFAULT_CONFIG` / `KIND_LABEL`.
4. **Test** — add a case in `tests/engine.test.ts`.
5. **Example (optional)** — add a workflow using it to `src/lib/examples.ts` so it shows up with one click.
