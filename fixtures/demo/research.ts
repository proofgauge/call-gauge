import OpenAI from "openai";

const client = new OpenAI({ apiKey: process.env.XAI_API_KEY, baseURL: "https://api.x.ai/v1" });

// Ask Grok to research a topic on the web and on X.
export async function research(topic: string) {
  const response = await client.responses.create({
    model: "grok-4.7",
    input: [{ role: "user", content: "Research: " + topic }],
    tools: [{ type: "web_search" }, { type: "x_search" }],
    reasoning: { effort: "none" },
  });
  return response.output_text;
}

// Same, with a cap on the search loop.
export async function quickLookup(topic: string) {
  const response = await client.responses.create({
    model: "grok-4.7",
    input: [{ role: "user", content: topic }],
    tools: [{ type: "web_search" }],
    max_turns: 2,
  });
  return response.output_text;
}
