# Winter Hacks 2026 — Official Requirements Checklist

Sources read on 2026-12-20: https://www.wemakedevs.org/aws/winter and https://www.wemakedevs.org/aws/winter/rules (fetched, HTTP 200). The tour-wide rulebook (`/aws/rules`) and the judges page were **not** read. Paraphrased; re-read the rules page before submitting.

## A. Verified from the official pages
| Item | What the page says | WarmRoute status |
|---|---|---|
| Deadline | Form closes **midnight IST, Sunday 20 Dec 2026**; "Deadlines are strict." Build clock started Thu 17 Dec 2026, 8 AM IST. | **Deadline passed:** re-read 2026-12-21 (about 02:00 IST). The pages still say "The form closes at midnight IST" and the rules say that once the deadline passes "the form closes and no project can be entered after it". No grace period is mentioned. |
| A submission is | A **public repository**, a **demo video up to 3 minutes**, and a **short writeup** covering the problem, the build, and where AWS fits. | Repo public (verified). Writeup prepared. **Video not yet recorded.** |
| Demo video | Uploaded to **YouTube**, public or unlisted, must open in a signed-out browser. No live demo or call: judges see only what is submitted. | PREPARED (script); owner must record/upload/test signed-out. |
| AWS | "Your project has to use AWS, and your demo video has to show it. Naming AWS in the writeup alone is not enough." Using an AWS open-source project or AWS services is mandatory to win a prize. The overview lists **SAM CLI** among open-source tools that run locally with no AWS account. DynamoDB Local is not named on the page (unverified whether it counts on its own). | SAM CLI + `sam local` Lambda containers are the on-screen AWS element in the demo script. No cloud deployment exists. |
| Judging (5 criteria, no weights published) | Idea and impact; Built on AWS; Design and usability; Execution ("Working. One feature that runs beats five that almost do."); Demo video. | Addressed in writeup/demo. |
| Build period / old projects | Work must start when the clock starts; "Old projects do not count"; planning/learning before is fine; open-source libraries/templates allowed, only what was added during the event is judged. A history/date mismatch disqualifies the team. | See §C — history starts 17 Dec 13:53 IST (after 8 AM IST). |
| AI tools | Allowed; **list the ones you used in the writeup.** | Writeup lists Claude Code; owner must confirm no other tools. |
| Team | 1–4 people; each member registers individually; one submission per team. | Owner to confirm team. |
| Eligibility | University students in India, 18+. Each member needs a WeMakeDevs account and an AWS Builder Center profile with **student enrollment verified** (mandatory; the page says before or after submitting; the fast-track section wording suggests earlier — unresolved). Verification: https://bit.ly/abc-verify | OWNER ACTION. |
| Declarations | Work must be the entrant's own; third-party material needs credit + licence; WeMakeDevs/AWS may show the project and name the team; Code of Conduct applies. Fast-track (separate, optional-sounding): consent to share submissions/personal info with Amazon recruitment. | OWNER must read and confirm. Nothing was declared on the owner's behalf. |
| Prizes | AWS credits (1st $3,000; 2nd–8th $1,000); certificate for all submitters. Staff/judges cannot win. | n/a |

## B. NOT verified (blocked)
- **Submission form URL and its field list.** Neither page links the submission form ("Submit on your hackathon's own submission form"). The only form link found is a credits request, which is not the submission form. The form likely sits behind login/check-in; I have no authenticated session, so no field names were read. See `SUBMISSION_FORM_CHECKLIST.md` for the best-effort field plan (clearly marked as unverified).
- The full rulebook at `/aws/rules`.
- Whether DynamoDB Local alone satisfies the "AWS" criterion (SAM CLI is explicitly listed).

## C. Eligibility risk review (repository history)
| Evidence | Finding |
|---|---|
| `dbedc25` "first commit" | 2026-12-17 13:53:28 +0530 — **after** the 8 AM IST start. |
| GitHub repo `created_at` | 2026-12-17T08:23:10Z = 13:53 IST (same moment). |
| Earlier commits | None. History: 8 commits, 17–19 Dec 2026, all after the start. |
| Planning documents | The architecture/decision docs (17 Dec) are planning, which the rules allow. Their content was written after the build start. |
| Risk | **Low from repository evidence.** Residual risk the owner must judge: whether any design work or code for WarmRoute existed anywhere *before* 8 AM IST on 17 Dec (the repo cannot show that). If so, flag it honestly; do not alter history. Also: the code was largely produced with an AI coding assistant (allowed, must be disclosed). |
| Third-party code | npm dependencies (React, Vite, Tailwind, Zod, AWS SDK, etc.) are open-source libraries — allowed; credit them (writeup lists the stack). |

## D. Repository default branch (RESOLVED 2026-12-21)
PR #1 and PR #2 were merged, so `main` (`f815a5d`) now contains the full project. The notes below are the original finding, kept for history.

### Original finding
- GitHub **default branch is `main`, which still points at `dbedc25` (only the README)**. All the work is on `feature/mvp-implementation` (`203e0e4`). A judge opening the repository URL sees an almost empty repo. Fix options (owner decision): (1) fast-forward `main` to `203e0e4` (`git push origin 203e0e4:main`; no history rewrite, `main` is an ancestor); or (2) change the default branch in GitHub settings to `feature/mvp-implementation`; or (3) submit the branch URL. Not done: merging and repo-setting changes need approval.
- New submission files created after `203e0e4` are **committed locally only** and must be pushed for judges to see them.

## E. Owner confirmations required before submitting
1. Student enrollment verified on AWS Builder Center (https://bit.ly/abc-verify) for every team member; accounts on WeMakeDevs.
2. Team members and count.
3. That no part of WarmRoute existed before 8 AM IST 17 Dec 2026.
4. AI tools used (writeup lists Claude Code only).
5. Any consent/declaration checkboxes on the form (read and accept personally).
6. Video recorded, uploaded to YouTube (public/unlisted), link opens signed out.
