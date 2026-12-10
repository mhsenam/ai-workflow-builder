import type { Workflow } from "./types";

export interface ExampleWorkflow {
  id: string;
  name: string;
  description: string;
  workflow: Workflow;
}

const ARTICLE_TEXT = `Remote work has quietly rewritten how software teams are built. Instead of hiring within commuting distance of an office, companies now hire the best person for the job wherever they live. That shift rewards engineers who can write clearly, work across time zones, and ship without constant supervision. The trade-off is real too: without hallway conversations, teams need better documentation, explicit decisions, and deliberate social time. The teams that thrive treat remote work as a different way of working, not just the office with a longer commute.`;

export const EXAMPLES: ExampleWorkflow[] = [
  {
    id: "summarise-then-translate",
    name: "Summarise, then translate",
    description:
      "Takes a paragraph about remote work, summarises it with a Prompt node, then translates the summary to Spanish.",
    workflow: {
      nodes: [
        {
          id: "input",
          kind: "prompt",
          label: "Summarise article",
          config: {
            prompt: "Summarise the following text in two sentences.",
            inputText: ARTICLE_TEXT,
          },
          position: { x: 40, y: 60 },
        },
        {
          id: "translate",
          kind: "transform",
          label: "Translate to Spanish",
          config: { operation: "translate" },
          position: { x: 380, y: 60 },
        },
        {
          id: "out",
          kind: "output",
          label: "Result",
          config: {},
          position: { x: 720, y: 60 },
        },
      ],
      edges: [
        { id: "e1", source: "input", target: "translate" },
        { id: "e2", source: "translate", target: "out" },
      ],
    },
  },
  {
    id: "brainstorm-then-pick-best",
    name: "Brainstorm, then pick best",
    description:
      "Brainstorms blog-post ideas about a topic, then picks the strongest one. Two Prompt nodes chained together.",
    workflow: {
      nodes: [
        {
          id: "ideas",
          kind: "prompt",
          label: "Brainstorm ideas",
          config: {
            prompt: "Brainstorm 5 blog post ideas about the topic below.",
            inputText: "remote work for software engineers",
          },
          position: { x: 40, y: 60 },
        },
        {
          id: "pick",
          kind: "prompt",
          label: "Pick the best",
          config: { prompt: "Pick the best idea from the list and explain why it wins." },
          position: { x: 380, y: 60 },
        },
        {
          id: "out",
          kind: "output",
          label: "Winner",
          config: {},
          position: { x: 720, y: 60 },
        },
      ],
      edges: [
        { id: "e1", source: "ideas", target: "pick" },
        { id: "e2", source: "pick", target: "out" },
      ],
    },
  },
  {
    id: "shout-it-out",
    name: "Summarise, then shout it",
    description:
      "Summarises the same article, then runs it through an UPPERCASE transform — a quick way to see a Transform node in action.",
    workflow: {
      nodes: [
        {
          id: "input",
          kind: "prompt",
          label: "Summarise article",
          config: {
            prompt: "Summarise the following text in two sentences.",
            inputText: ARTICLE_TEXT,
          },
          position: { x: 40, y: 60 },
        },
        {
          id: "shout",
          kind: "transform",
          label: "Make it loud",
          config: { operation: "uppercase" },
          position: { x: 380, y: 60 },
        },
        {
          id: "out",
          kind: "output",
          label: "Result",
          config: {},
          position: { x: 720, y: 60 },
        },
      ],
      edges: [
        { id: "e1", source: "input", target: "shout" },
        { id: "e2", source: "shout", target: "out" },
      ],
    },
  },
];
