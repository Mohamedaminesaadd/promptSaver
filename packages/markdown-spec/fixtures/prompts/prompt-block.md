---
type: prompt
title: Review code
variables:
  - name: language
    type: select
    options: [Python, TypeScript]
  - name: code
    type: multiline
    required: true
---
# Review code

This text documents the prompt and mentions {{ignored}}.

```python
print("{{also_ignored}}")
```

```prompt
You are a careful reviewer of {{language}} code.

  Review this:
{{code}}
```

After the block: {{after}}.

```prompt
A second prompt block is documentation: {{second}}.
```
