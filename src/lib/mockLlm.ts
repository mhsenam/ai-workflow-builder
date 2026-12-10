/**
 * Mock LLM provider.
 *
 * Deterministic, plausible text derived from the input — no API key, no
 * network, no randomness. The same prompt + input always produces the same
 * output, which keeps demo runs (and tests) reproducible.
 *
 * The mock recognises a few common intents from the prompt text
 * (summarise / translate / brainstorm / pick-best) and falls back to a
 * generic "respond to the prompt using the input" answer.
 */

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with",
  "is", "are", "it", "this", "that", "please", "me", "my", "your",
]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function keywords(text: string, max = 6): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of words(text)) {
    if (!STOPWORDS.has(w) && !seen.has(w)) {
      seen.add(w);
      out.push(w);
      if (out.length >= max) break;
    }
  }
  return out;
}

/** First `n` words of the text, with an ellipsis when truncated. */
export function excerpt(text: string, n = 30): string {
  const ws = text.split(/\s+/).filter(Boolean);
  return ws.length <= n ? ws.join(" ") : ws.slice(0, n).join(" ") + " …";
}

function summarise(input: string): string {
  const s = sentences(input);
  if (s.length === 0) return "Nothing to summarise — the input was empty.";
  if (s.length === 1) return `In short: ${excerpt(input, 25)}`;
  return s.slice(0, 2).join(" ");
}

const TRANSLATIONS: Record<string, Record<string, string>> = {
  spanish: {
    hello: "hola", world: "mundo", thank: "gracias", you: "tú",
    good: "bueno", morning: "mañana", friend: "amigo", cat: "gato",
    dog: "perro", love: "amor", time: "tiempo", today: "hoy",
    // Common words from the example workflows, so demo translations visibly change.
    remote: "remoto", work: "trabajo", has: "ha", quietly: "silenciosamente",
    rewritten: "reescrito", how: "cómo", software: "software", teams: "equipos",
    are: "son", built: "construidos", instead: "en lugar", of: "de",
    hiring: "contratación", within: "dentro", commuting: "desplazamiento",
    distance: "distancia", office: "oficina", companies: "empresas",
    now: "ahora", the: "el", hire: "contratar", best: "mejor",
    person: "persona", for: "para", job: "trabajo", wherever: "donde sea",
    they: "ellos", live: "viven", that: "que", shift: "cambio",
    rewards: "recompensa", engineers: "ingenieros", who: "quien",
    can: "pueden", write: "escribir", clearly: "claramente",
    across: "a través de", zones: "zonas", and: "y", ship: "enviar",
    without: "sin", constant: "constante", supervision: "supervisión",
    is: "es", a: "un", to: "a", in: "en", it: "eso",
  },
  french: {
    hello: "bonjour", world: "monde", thank: "merci", you: "tu",
    good: "bon", morning: "matin", friend: "ami", cat: "chat",
    dog: "chien", love: "amour", time: "temps", today: "aujourd'hui",
  },
  german: {
    hello: "hallo", world: "welt", thank: "danke", you: "du",
    good: "gut", morning: "morgen", friend: "freund", cat: "katze",
    dog: "hund", love: "liebe", time: "zeit", today: "heute",
  },
};

function translate(input: string, targetLang: string): string {
  const lang = targetLang.toLowerCase();
  const dict = TRANSLATIONS[lang];
  if (!dict) {
    return `[Mock translation to ${targetLang}]: ${excerpt(input, 40)}`;
  }
  const translated = input
    .split(/\b/)
    .map((tok) => {
      const replacement = dict[tok.toLowerCase()];
      if (!replacement) return tok;
      // Preserve a leading capital (e.g. sentence-initial "Remote" -> "Remoto").
      return /^[A-Z]/.test(tok)
        ? replacement.charAt(0).toUpperCase() + replacement.slice(1)
        : replacement;
    })
    .join("");
  return translated;
}

function brainstorm(topic: string): string {
  const keys = keywords(topic);
  const seed = keys.length > 0 ? keys.join(" ") : "the topic";
  const templates = [
    `A beginner-friendly guide to ${seed}`,
    `Five surprising facts about ${seed}`,
    `How ${seed} will change in the next five years`,
    `The most common mistakes people make with ${seed} — and how to avoid them`,
    `A hands-on project that teaches ${seed} by building something real`,
  ];
  return templates.map((t, i) => `${i + 1}. ${t}`).join("\n");
}

function pickBest(input: string): string {
  const lines = input
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return "No candidates to choose from — the input was empty.";
  const first = lines[0].replace(/^\d+[.)]\s*/, "");
  return (
    `Best pick: ${first}\n` +
    `Reason: it is the most concrete and actionable of the ${lines.length} options, ` +
    `and it works as a starting point for the rest.`
  );
}

export interface MockLlmOptions {
  /** Target language for translate-style prompts, e.g. "spanish". */
  targetLang?: string;
}

/**
 * Deterministic mock completion. `prompt` is the node's instruction,
 * `input` is the text arriving from upstream nodes (may be empty).
 */
export function mockComplete(prompt: string, input: string, options: MockLlmOptions = {}): string {
  const p = prompt.toLowerCase();
  const text = input.trim();

  if (/summar/.test(p)) {
    if (!text) return "Nothing to summarise — the input was empty.";
    return summarise(text);
  }
  if (/translat/.test(p)) {
    if (!text) return "Nothing to translate — the input was empty.";
    const lang =
      options.targetLang ??
      (/spanish/.test(p)
        ? "spanish"
        : /french/.test(p)
          ? "french"
          : /german/.test(p)
            ? "german"
            : "spanish");
    return translate(text, lang);
  }
  if (/brainstorm|ideas|generate.*(idea|topic|title)/.test(p)) {
    return brainstorm(text || prompt);
  }
  if (/pick|choose|best/.test(p)) {
    return pickBest(text);
  }
  if (!text) {
    return `Mock response: ${prompt} (no input was provided, so this is a standalone answer based on the prompt alone.)`;
  }
  const keys = keywords(text, 4);
  return (
    `Mock response to "${excerpt(prompt, 12)}": ` +
    `based on the input${keys.length ? ` (key themes: ${keys.join(", ")})` : ""}, ` +
    `the main point is: ${excerpt(text, 25)}`
  );
}
