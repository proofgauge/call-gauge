import { xai } from "@ai-sdk/xai";
import { generateText } from "ai";

// Earlier versions used grok-3 here; this comment must not be flagged.
const result = await generateText({
  model: xai("grok-4.7"),
  prompt: "Explain how neural networks learn in two sentences.",
});
console.log(result.text);
