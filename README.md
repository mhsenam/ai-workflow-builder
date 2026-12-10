Drag, connect, and run small AI workflows in the browser — a mini version of what Mohsen built at work.

# AI Workflow Builder

A small, complete workflow canvas: drag **Prompt / LLM**, **Text Transform**, and **Output** nodes onto a canvas, connect them with edges, press **Run**, and watch each node execute in topological order with live per-node status streamed over a WebSocket. It ships with three prebuilt example workflows and a built-in mock LLM, so it runs end-to-end with no API key at all.

## How it works / architecture

```
Browser (React Flow canvas) ──WebSocket /api/ws──► Custom server (server.ts)
        ▲                                              │
        │  RunEvent stream: node-status / node-output   ▼
        └────────────────────────────  engine (src/lib/engine.ts)
                                          ├─ topologicalSort (Kahn) + cycle detection
                                          ├─ executeNode per kind
                                          └─ mockComplete (src/lib/mockLlm.ts)
                                             deterministic mock LLM, no key needed
```

- **Canvas** (`src/components/WorkflowCanvas.tsx`): React Flow canvas with three custom node types. Nodes are editable inline (prompt text, starting text, transform operation). Connections are validated as you draw them: self-loops, duplicate edges, and cycle-creating edges are rejected with a clear message.
- **Execution** (`src/lib/engine.ts`): pure functions. `topologicalSort` orders nodes (Kahn's algorithm) and throws a `WorkflowError` naming the cycle when one exists. `executeNode` runs one node; `runWorkflow` runs a whole workflow synchronously (used by tests).
- **Server** (`server.ts`): a small custom Next.js server that also hosts a WebSocket endpoint at `/api/ws`. On a `run` message it validates the workflow, then executes nodes one by one in topological order, streaming `node-status`, `node-output`, `node-error`, and `run-done` / `run-error` events. A short delay between nodes makes progress visible; it is not part of the semantics.
- **Mock LLM** (`src/lib/mockLlm.ts`): deterministic, plausible text derived from the input. It recognises summarise / translate / brainstorm / pick-best intents from the prompt and falls back to a generic response. Same prompt + input always gives the same output.

## Setup

```bash
npm install
cp .env.example .env   # optional — no key is required
```

Environment variables (see `.env.example`):

| Variable | Required | What it does |
| --- | --- | --- |
| `OPENAI_API_KEY` | No | Reserved for a future real-provider step. Unset = demo (mock) mode. |
| `LLM_PROVIDER` | No | `mock` (default). `openai` is reserved, not implemented yet. |
| `PORT` | No | Port to listen on (default `3000`). |

## How to run it

```bash
npm run dev      # dev server + WebSocket at http://localhost:3000
npm run build    # production build
npm start        # production server (same port, same WebSocket)
npm run typecheck
npm test         # vitest
```

### Demo mode (no API key)

Just run `npm run dev` and open http://localhost:3000. Click any example — **Summarise, then translate**, **Brainstorm, then pick best**, or **Summarise, then shout it** — then press **▶ Run workflow**. Prompt nodes answer with the mock provider, so the whole workflow runs with zero setup. The header badge says "Demo mode: no API key needed" while no key is configured.

### With a real LLM key (not yet wired up)

`OPENAI_API_KEY` is accepted in `.env` but the real-provider call is not implemented in this version — Prompt nodes always use the mock provider for now. Wiring it up means adding a real `complete()` branch in `src/lib/engine.ts` behind the `LLM_PROVIDER` flag; see "How to add a new node type" for where the seams are. **Never commit a real key** — `.env` is gitignored and `.env.example` contains no secrets.

## How to add a new node type

1. **Type** — add the kind to `NodeKind` in `src/lib/types.ts`.
2. **Execute** — add a `case` in `executeNode` (`src/lib/engine.ts`) that takes the node's `config` and upstream `inputs` and returns a string. Throw a `WorkflowError` with a human-readable message for bad config or missing input.
3. **Render** — add a custom node component in `src/components/WorkflowCanvas.tsx`, register it in `nodeTypes`, and add its default config/label to `DEFAULT_CONFIG` / `KIND_LABEL`.
4. **Test** — add a case in `tests/engine.test.ts` for the new execution path.
5. **Example (optional)** — add a workflow using it to `src/lib/examples.ts` so it shows up on the canvas with one click.

## Demo note

A good 60-second demo: load **Summarise, then translate**, press Run, and point at the per-node status dots flipping `queued → running → done` while the summary appears in the first node, the Spanish version in the second, and the final text in the bottom panel. Then drag a Transform node onto the canvas, connect it after the translator, set it to UPPERCASE, and run again to show the canvas is editable, not just a canned demo.

## Project layout

```
server.ts                    Custom Next.js server + WebSocket (/api/ws)
src/app/                     App Router: layout, page, globals.css
src/components/              WorkflowCanvas + the three custom node types
src/lib/
  types.ts                   Workflow / node / RunEvent types
  engine.ts                  Topological sort, cycle detection, node execution
  mockLlm.ts                 Deterministic mock LLM provider
  examples.ts                The 3 prebuilt example workflows
tests/engine.test.ts         Vitest: ordering, cycles, mock LLM, node execution
.github/workflows/ci.yml    Install → typecheck → test → build
```
