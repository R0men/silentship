# Office.js change trigger

A GitHub Action that tells your workflow when a new Office.js build has reached Microsoft's CDN, so your add-in's
tests run against it. No token, no account: it reads the public [silentship API](https://silentship.dev/developers).

```yaml
name: Office.js changed
on:
  schedule:
    - cron: "17 * * * *"
  workflow_dispatch:

jobs:
  check:
    runs-on: ubuntu-latest
    outputs:
      changed: ${{ steps.office-js.outputs.changed }}
    steps:
      - id: office-js
        uses: R0men/silentship/action@main

  test:
    needs: check
    if: needs.check.outputs.changed == 'true'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: npm ci && npm test
```

Inputs, outputs and limits: [silentship.dev/github-action](https://silentship.dev/github-action).
How it works inside: [`docs/architecture/github-action.md`](../docs/architecture/github-action.md).
