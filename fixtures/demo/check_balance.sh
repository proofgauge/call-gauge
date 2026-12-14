#!/bin/sh
# Quick test call from the command line.
curl https://api.x.ai/v1/chat/completions \
  -H "Authorization: Bearer $XAI_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "grok-4-0709",
    "messages": [{"role": "user", "content": "Hello"}],
    "frequency_penalty": 0.2
  }'
