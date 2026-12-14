import os
from openai import OpenAI

client = OpenAI(api_key=os.environ["XAI_API_KEY"], base_url="https://api.x.ai/v1")


def answer(question: str) -> str:
    completion = client.chat.completions.create(
        model="grok-3",
        messages=[
            {"role": "system", "content": "You are a friendly support agent."},
            {"role": "user", "content": question},
        ],
        presence_penalty=0.5,
        temperature=0.3,
    )
    return completion.choices[0].message.content


def careful_answer(question: str) -> str:
    completion = client.chat.completions.create(
        model="grok-4.7",
        messages=[{"role": "user", "content": question}],
        stop=["\n\n"],
        reasoning={"effort": "high"},
    )
    return completion.choices[0].message.content


def answer_with_news(question: str) -> str:
    completion = client.chat.completions.create(
        model="grok-4.3",
        messages=[{"role": "user", "content": question}],
        extra_body={"search_parameters": {"mode": "auto"}},
    )
    return completion.choices[0].message.content
