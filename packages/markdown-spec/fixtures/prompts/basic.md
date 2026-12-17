---
type: prompt
title: Explain a concept
description: Explain a topic for a given audience.
category: Learning
model: claude-sonnet-5-5
tags: [learning, explain]
variables:
  - name: topic
    description: What to explain
    required: true
  - name: audience
    type: select
    options: [beginner, expert]
    default: beginner
  - name: words
    type: number
    default: 150
---
Explain {{ topic }} to a {{audience}} in about {{words}} words.
Use the template syntax \{{literal}} when you show placeholders.
Not variables: {{1abc}}, {{a-b}}, {{ }}, {single}.
Repeat the topic: {{topic}}.
