import { describe, expect, it } from "vitest";
import { executeNode, findCycle, runWorkflow, topologicalSort, WorkflowError, wouldCreateCycle } from "../src/lib/engine";
import { mockComplete } from "../src/lib/mockLlm";
import type { Workflow, WorkflowNode } from "../src/lib/types";

function node(id: string, kind: WorkflowNode["kind"], config: Record<string, string> = {}): WorkflowNode {
  return { id, kind, label: id, config, position: { x: 0, y: 0 } };
}

describe("topologicalSort", () => {
  it("orders a linear chain", () => {
    const workflow: Workflow = {
      nodes: [node("a", "prompt"), node("b", "transform"), node("c", "output")],
      edges: [
        { id: "e1", source: "a", target: "b" },
        { id: "e2", source: "b", target: "c" },
      ],
    };
    expect(topologicalSort(workflow)).toEqual(["a", "b", "c"]);
  });

  it("orders a diamond so shared parents run first", () => {
    const workflow: Workflow = {
      nodes: [node("a", "prompt"), node("b", "transform"), node("c", "transform"), node("d", "output")],
      edges: [
        { id: "e1", source: "a", target: "b" },
        { id: "e2", source: "a", target: "c" },
        { id: "e3", source: "b", target: "d" },
        { id: "e4", source: "c", target: "d" },
      ],
    };
    const order = topologicalSort(workflow);
    expect(order[0]).toBe("a");
    expect(order[order.length - 1]).toBe("d");
    expect(new Set(order).size).toBe(4);
  });

  it("keeps disconnected nodes in the order", () => {
    const workflow: Workflow = {
      nodes: [node("a", "prompt"), node("b", "output")],
      edges: [],
    };
    expect(topologicalSort(workflow).sort()).toEqual(["a", "b"]);
  });

  it("rejects an edge pointing at an unknown node", () => {
    const workflow: Workflow = {
      nodes: [node("a", "prompt")],
      edges: [{ id: "e1", source: "a", target: "ghost" }],
    };
    expect(() => topologicalSort(workflow)).toThrowError(WorkflowError);
    expect(() => topologicalSort(workflow)).toThrowError(/unknown target/);
  });

  it("rejects a self-loop", () => {
    const workflow: Workflow = {
      nodes: [node("a", "prompt")],
      edges: [{ id: "e1", source: "a", target: "a" }],
    };
    expect(() => topologicalSort(workflow)).toThrowError(/itself/);
  });
});

describe("cycle detection", () => {
  it("throws a WorkflowError naming the cycle", () => {
    const workflow: Workflow = {
      nodes: [node("a", "prompt"), node("b", "transform"), node("c", "output")],
      edges: [
        { id: "e1", source: "a", target: "b" },
        { id: "e2", source: "b", target: "c" },
        { id: "e3", source: "c", target: "a" },
      ],
    };
    expect(() => topologicalSort(workflow)).toThrowError(WorkflowError);
    expect(() => topologicalSort(workflow)).toThrowError(/Cycle detected: a → b → c → a/);
  });

  it("findCycle returns the cycle path", () => {
    const workflow: Workflow = {
      nodes: [node("a", "prompt"), node("b", "transform")],
      edges: [
        { id: "e1", source: "a", target: "b" },
        { id: "e2", source: "b", target: "a" },
      ],
    };
    expect(findCycle(workflow)).toEqual(["a", "b", "a"]);
  });

  it("wouldCreateCycle predicts a cycle before the edge is added", () => {
    const workflow: Workflow = {
      nodes: [node("a", "prompt"), node("b", "transform")],
      edges: [{ id: "e1", source: "a", target: "b" }],
    };
    expect(wouldCreateCycle(workflow, "b", "a")).toBe(true);
    expect(wouldCreateCycle(workflow, "a", "b")).toBe(false);
  });
});

describe("mock LLM provider", () => {
  it("is deterministic: same input, same output", () => {
    const a = mockComplete("Summarise this", "Cats sleep all day. Dogs bark at night.");
    const b = mockComplete("Summarise this", "Cats sleep all day. Dogs bark at night.");
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(0);
  });

  it("summarises to the first sentences", () => {
    const out = mockComplete(
      "Summarise the following text",
      "First sentence here. Second sentence here. Third sentence here.",
    );
    expect(out).toContain("First sentence here.");
    expect(out).not.toContain("Third sentence here.");
  });

  it("translates known words to Spanish", () => {
    const out = mockComplete("Translate this to spanish", "Hello world");
    expect(out.toLowerCase()).toContain("hola");
    expect(out.toLowerCase()).toContain("mundo");
  });

  it("visibly changes the example summary when translating it", () => {
    const summary =
      "Remote work has quietly rewritten how software teams are built.";
    const out = mockComplete("Translate this to spanish", summary);
    expect(out).not.toBe(summary);
    expect(out.toLowerCase()).toContain("remoto");
    expect(out.toLowerCase()).toContain("trabajo");
  });

  it("brainstorms a numbered list", () => {
    const out = mockComplete("Brainstorm blog post ideas", "remote work");
    expect(out).toMatch(/1\./);
    expect(out.toLowerCase()).toContain("remote");
  });
});

describe("executeNode", () => {
  it("runs a prompt node from its own starting text", () => {
    const out = executeNode(
      node("a", "prompt", { prompt: "Summarise this", inputText: "One. Two. Three." }),
      [],
    );
    expect(out).toContain("One.");
  });

  it("fails a prompt node with no prompt", () => {
    expect(() => executeNode(node("a", "prompt", { prompt: "" }), [])).toThrowError(/no prompt/);
  });

  it("uppercases with the transform node", () => {
    expect(
      executeNode(node("t", "transform", { operation: "uppercase" }), ["hello there"]),
    ).toBe("HELLO THERE");
  });

  it("fails a transform node with no input", () => {
    expect(() =>
      executeNode(node("t", "transform", { operation: "uppercase" }), []),
    ).toThrowError(/no input/);
  });

  it("passes input through the output node", () => {
    expect(executeNode(node("o", "output"), ["final text"])).toBe("final text");
  });
});

describe("runWorkflow", () => {
  it("runs summarise-then-translate end to end", () => {
    const article =
      "Remote work changed hiring. Teams now hire anywhere. Writing clearly matters more than ever.";
    const workflow: Workflow = {
      nodes: [
        node("s", "prompt", { prompt: "Summarise this", inputText: article }),
        node("t", "transform", { operation: "translate" }),
        node("o", "output"),
      ],
      edges: [
        { id: "e1", source: "s", target: "t" },
        { id: "e2", source: "t", target: "o" },
      ],
    };
    const { results, finalOutput } = runWorkflow(workflow);
    expect(results.map((r) => r.status)).toEqual(["done", "done", "done"]);
    expect(finalOutput.length).toBeGreaterThan(0);
    expect(finalOutput).toBe(results[2].output);
  });

  it("stops at the first failing node and names it", () => {
    const workflow: Workflow = {
      nodes: [
        node("bad", "prompt", { prompt: "" }),
        node("o", "output"),
      ],
      edges: [{ id: "e1", source: "bad", target: "o" }],
    };
    expect(() => runWorkflow(workflow)).toThrowError(/Node "bad" failed/);
  });

  it("refuses a cyclic workflow", () => {
    const workflow: Workflow = {
      nodes: [node("a", "prompt", { prompt: "hi" }), node("b", "output")],
      edges: [
        { id: "e1", source: "a", target: "b" },
        { id: "e2", source: "b", target: "a" },
      ],
    };
    expect(() => runWorkflow(workflow)).toThrowError(/Cycle detected/);
  });
});
