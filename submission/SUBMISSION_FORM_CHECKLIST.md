# Submission form checklist (BEST-EFFORT — the real form was NOT accessible)

The official pages do not link the submission form ("Submit on your hackathon's own submission form"), and no authenticated session was available, so **no actual field names were read**. The rows below follow the three deliverables stated in the rules (repo, video ≤3 min on YouTube, short writeup) plus typical fields; rename to match the real form.

| Likely field | Recommended answer | Source | Owner confirmation? |
|---|---|---|---|
| Project name | WarmRoute — Winter Relief Coordination and Delivery Platform | README | no |
| Short description / tagline | WarmRoute turns donated winter supplies into inventory, allocates scarce stock by an explainable urgency score, and lets volunteers claim deliveries with a database-level guarantee that exactly one volunteer wins each delivery. | PROJECT_WRITEUP | no |
| Writeup (problem, build, where AWS fits) | Paste `submission/PROJECT_WRITEUP.md` | PROJECT_WRITEUP | review |
| Repository URL | https://github.com/manikanta-tamminana/warmRoute (public). **Make sure the default branch shows the code (see checklist §D) or give the branch URL:** https://github.com/manikanta-tamminana/warmRoute/tree/feature/mvp-implementation | GitHub API | **yes (branch/main decision)** |
| Demo video (YouTube, ≤3 min, public/unlisted) | _(link after upload)_ | owner | **yes** |
| AWS usage | AWS SAM CLI + `sam local` Lambda containers + DynamoDB Local executed; SAM template (HTTP API, 5 Lambda functions, DynamoDB, SSM, CloudWatch logs) validated and built; **not deployed** | writeup §AWS | review |
| AI tools used | Claude Code (Anthropic) — add any others | writeup | **yes** |
| Team members / count | _(owner)_ | — | **yes** |
| Student verification / Builder Center profile | _(owner — do not assert on their behalf)_ | https://bit.ly/abc-verify | **yes** |
| Consent / originality / code-of-conduct checkboxes | _(owner must read and tick personally)_ | rules page | **yes** |
| Deployment URL | **None** — leave blank / "not deployed" | — | no |
