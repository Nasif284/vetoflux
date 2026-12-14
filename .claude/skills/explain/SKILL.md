---
name: explain
description: Teach me the code from the last commit (or a given file) so I understand it. Read-only.
argument-hint: "[commit-or-file, default HEAD]"
disable-model-invocation: true
disallowed-tools: Edit, Write
---
I am learning while building. Teach me what changed in ${ARGUMENTS:-HEAD}.

Changed files:
!`git show --stat --oneline ${ARGUMENTS:-HEAD} 2>/dev/null | head -30`

1. One paragraph: what this commit does for Vetoflux and which spec step it completes.
2. Walk the code in this order, quoting the key lines (file:line): tests → domain → use case
   → ports → adapters → wiring in main. For each part: what it does, why it sits in that
   layer, and what would break if it were missing.
3. Name every concept or library feature a junior developer may not know (e.g. RLS,
   refresh-token rotation, Fastify hooks, CEL) and explain each in 2–3 sentences, with a link
   to official docs.
4. Point out one security decision in this code and the attack it prevents.
5. End with 3 questions for me to answer in my own words. When I answer, check my answers
   honestly, correct what I got wrong, and don't move on until I can explain it.
Don't change any files.
