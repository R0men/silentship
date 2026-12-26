import { SITE } from "./site";

/** `owner/repo/action@ref` as a workflow writes it (action/action.yml of this repository). */
export const ACTION_REF = `${SITE.repo.replace("https://github.com/", "")}/action@main`;

/** The workflow shown on the home page and on /github-action. Hourly: a private repository pays per started minute. */
export const WORKFLOW = `name: Office.js changed
on:
  schedule:
    - cron: "17 * * * *"
  workflow_dispatch:

jobs:
  check:
    runs-on: ubuntu-latest
    outputs:
      changed: \${{ steps.office-js.outputs.changed }}
    steps:
      - id: office-js
        uses: ${ACTION_REF}

  test:
    needs: check
    if: needs.check.outputs.changed == 'true'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: npm ci && npm test`;
