import os
from openai import OpenAI

client = OpenAI(api_key=os.environ["XAI_API_KEY"], base_url="https://api.x.ai/v1")

response = client.responses.create(
    model="grok-4.7",
    input=[{"role": "user", "content": "Summarise today's news about solar power."}],
    tools=[{"type": "web_search"}],
    max_turns=3,
    reasoning={"effort": "low"},
)
print(response.output_text)
