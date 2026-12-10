# CI/CD & Production Deployment

How Dithr's GitHub Actions workflow validates changes and releases production.
The workflow lives in `.github/workflows/ci.yml` and is displayed in GitHub
Actions as **`Dithr - CI & Production Release`**.

Production URLs:

- Product overview: https://dithr.pages.dev/
- Web Studio: https://dithr.pages.dev/studio/

## Deployment architecture

There are exactly **two** production-release paths. Both end the same way:
code lands on `main`, a `push` event triggers a fresh validation run, and the
deployment job runs only after every validation job passes.

### Path A — External contributor (pull request)

```mermaid
flowchart TD
    A["Contributor branch<br/>(any branch name)"] --> B["Pull request<br/>targeting main"]
    B --> C["Validation run<br/>(pull_request event)"]
    C --> D["Production Deploy<br/>SKIPPED — by design"]
    D --> E{"Owner review<br/>& approval"}
    E -- "not merged" --> F["Nothing deploys"]
    E -- "owner merges into main" --> G["New push-triggered run<br/>(event = push, ref = main)"]
    G --> H["All validation jobs pass?"]
    H -- "yes" --> I["Production Deploy<br/>→ Cloudflare Pages"]
    H -- "no" --> J["Deployment skipped<br/>(needs failed)"]
```

Approval alone deploys nothing. The merge itself creates the `push` event on
`main` that makes the deployment possible.

### Path B — Repository owner (direct push)

```mermaid
flowchart TD
    A["Owner commits<br/>directly to main"] --> B["push event on main"]
    B --> C["Validation run"]
    C --> D["All validation jobs pass?"]
    D -- "yes" --> E["Production Deploy<br/>→ Cloudflare Pages"]
    D -- "no" --> F["Deployment skipped<br/>(needs failed)"]
```

### Jobs in the workflow

| Job (display name in GitHub Actions) | Job ID | Runs when | Purpose |
|---|---|---|---|
| `Python (ubuntu-latest - py3.10)`, `Python (ubuntu-latest - py3.13)`, `Python (windows-latest - py3.10)`, `Python (windows-latest - py3.13)` | `python-suite` (matrix) | PRs to `main`, pushes to `main` | Ruff, Mypy, Pytest on Ubuntu/Windows × Python 3.10/3.13 |
| `Web Studio - Validation` | `web-studio` | PRs to `main`, pushes to `main` | Node.js 22: `npm ci`, `npm run test:unit`, `npm run build` |
| `Production Deploy - main push only` | `deploy` | **Pushes to `main` only**, after both jobs above succeed | Builds `web/` and deploys to Cloudflare Pages project `dithr` |

The deployment job declares `needs: [python-suite, web-studio]` and is gated by:

```yaml
if: github.ref == 'refs/heads/main' && github.event_name == 'push'
```

This workflow deploys only the Web Studio to Cloudflare Pages. It does not
deploy the Render backend (see [Deployment Guide](DEPLOYMENT.md)).

## Trigger and deployment matrix

| Event | Validation | Production deployment |
|---|---|---|
| PR opened against `main` | Yes | Skipped |
| PR updated (new commits pushed to the PR branch) | Yes — new run; the earlier PR run may be cancelled by the workflow's concurrency setting | Skipped |
| PR approved but not merged | No new run — the workflow does not subscribe to review events, so approval alone triggers nothing | No |
| PR closed without merging | No | No |
| PR merged into `main` | Yes — a new push-triggered run on `main` | Yes, if all validation jobs pass |
| Owner pushes directly to `main` | Yes | Yes, if all validation jobs pass |
| Push to a feature branch with no PR to `main` | No run at all under the current triggers | No |
| Push to a feature branch that has an open PR targeting `main` | Yes — as the PR's `pull_request` event | Skipped |
| PR targeting a branch other than `main` | No run under the current triggers | No |

## Why Cloudflare sometimes shows "Skipped"

A skipped `Production Deploy - main push only` job in a **pull-request** run
is expected behavior — it is not a CI failure, not a Cloudflare
authentication problem, and not a deployment malfunction.

The deployment job's `if:` condition requires both a `push` event and the
`main` branch. Pull-request runs have the `pull_request` event, so GitHub
Actions evaluates the condition to false and marks the job **Skipped**
without executing any of its steps, including the Cloudflare/Wrangler step.
The validation jobs in the same run still execute normally, and the overall
run conclusion is determined by them.

The same job is also skipped (rather than failed) when a required validation
job fails on a `main` push, because the job `needs` both validation jobs.
Look at the validation jobs first when a deployment is missing.

## How to verify a production release

1. Open GitHub → Repository → **Actions**.
2. Select the latest relevant `Dithr - CI & Production Release` run.
3. Confirm its event is **`push`**.
4. Confirm the branch is **`main`**.
5. Confirm all five validation jobs passed: the four Python matrix jobs
   (Ubuntu/Windows × Python 3.10/3.13) and `Web Studio - Validation`.
6. Confirm **`Production Deploy - main push only`** completed successfully
   (not skipped, not failed).
7. Inspect the deployment job's logs for the Cloudflare deployment-completion
   message / deployment URL from the Wrangler `pages deploy` step.
8. Open the production domain and verify the expected release:
   - https://dithr.pages.dev/
   - https://dithr.pages.dev/studio/

If the latest run is a `pull_request` run, its deployment job will be skipped
— that is the pull-request validation path. A release is the later
`push`-to-`main` run described above.

## Repository permissions vs. workflow permissions

Two different things control "who can release", and they must not be confused:

- **GitHub branch protection / repository rulesets** control *who* may push
  to `main` or merge pull requests, whether approval is required, and which
  status checks must pass before merging. These are repository settings,
  configured in GitHub — not in this repository's YAML.
- **GitHub Actions workflow conditions** (`on:`, `needs:`, `if:`) control
  *when* validation and deployment jobs execute once an event occurs. The
  workflow file does not itself grant or deny anyone permission to push or
  merge, and it does not enforce contributor permissions.

In short: branch protection decides who can land code on `main`; the workflow
decides what happens automatically after that landing (validate, then — on
`main` pushes only — deploy).

> Maintainer note: if branch protection lists required status checks by their
> display names, keep those names in sync with the job `name:` values in
> `.github/workflows/ci.yml` (e.g. `Web Studio - Validation`,
> `Production Deploy - main push only`) whenever they are renamed. For
> example, the former Web Studio check name `Web Studio (Node 22)` must be
> replaced by `Web Studio - Validation` in the repository's branch-protection
> settings at the same time as the rename lands, or the old required check
> will never report.
