---
type: prompt
title: Metadata edge cases
variables:
  - just a string
  - name: 9lives
  - name: color
    type: colour
  - name: color
    description: duplicate
  - name: size
    type: select
  - name: count
    type: number
    default: many
  - name: mood
    type: select
    options: [calm, 3, true]
    default: angry
  - name: flag
    required: "yes"
    default: true
  - name: unused
    description: Not in the text
---
{{color}} {{size}} {{count}} {{mood}} {{flag}} {{9lives}}
