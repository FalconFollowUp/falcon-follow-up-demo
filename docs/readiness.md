# Strategy and readiness

[Back to README](../README.md) · [Roadmap](roadmap.md) · [Risk register](risk-register.md)

Four questions to ask before a team relies on an app with AI in it, answered for Falcon Follow-up on 2026-12-20.
**Ready** means built and tested. **Partly** means it works with the limits listed. **Not yet** means it is not built or not proven.

| Area | State | In one line |
|---|---|---|
| Strategy | Partly | The goal and the limits are clear; no real coach has tried it yet |
| Cloud readiness | Partly | A free online demo runs in a container; a real team's data should not go there |
| API connectivity | Ready for one AI service | Failures, limits and costs are handled; there is no second AI service to fall back on |
| Trust | Partly | Strong controls that are tested; no independent review and no legal approval for student data |

## In numbers

Measured on 2026-12-20 with made-up data only, unless a row says otherwise. Zeros that still need work are shown on purpose.

| Area | What was measured | Result | What it means |
|---|---|---|---|
| **Strategy** | Homework found by AI in 19 made-up practice notes | **69 of 69** | All with the right player and due date; 4 had none to find |
|  | AI suggestions that did not match the expected answer | **2 of 85** (was 39 of 119) | After three checking rules in code. They were written from these same notes, so new notes will do worse; the coach still checks every one |
|  | Player ratings or rankings made by the app | **0** | By design |
|  | Real coaches who have tested it | **0 so far** | A test for 2 to 3 coaches is ready |
| **Cloud readiness** | Monthly cost of the online demo | **$0** | Free hosting, no AI calls |
|  | Memory it runs in | **512 MB** | Checked automatically after a code push |
|  | Backups restored in a full test | **1 of 1** | A note and its photo came back in a second app |
|  | Daily backups kept | **14** | Must be turned on by whoever runs the server |
| **API connectivity** | Addresses (routes) in the app's own API | **115** | Each tested for who may use it |
|  | AI problems with a plain message for the coach | **4 of 4 types** | Out of tokens, busy, key problem, not answering |
|  | Ask Aivana test cases passed | **39 of 39** | Made-up records, code only, no live AI |
|  | AI services connected | **1** | Aivana; no second one to fall back on |
| **Trust** | Attempts without permission that got in | **0 of 528** | Not signed in, or a player trying coach pages |
|  | AI requests that leaked a marked health sentence | **0 of 10** | The filter goes by words, so it can miss some |
|  | Kinds of data stored encrypted | **26** | Such as names, notes, records and chats |
|  | Automatic tests passing | **501 of 501** | On the developer's computer, 2026-12-20 |
|  | Outside security reviews | **0** | Not ready for real student data |

Where the numbers come from: the practice-note results are one live AI run on 2026-11-21 ([extraction-benchmark.md](extraction-benchmark.md)),
on examples the developers wrote, so they are not independent proof. Questions: [assistant-accuracy.md](assistant-accuracy.md).
Access, health and backup checks: `test_security_suite.py`, `test_privacy_controls.py` and `test_system_and_backup.py`.
The 528 attempts are 106 routes tried 2 ways without signing in, and 79 coach routes tried 4 ways as a player.
The 501 tests are 143 Django, 199 shared helper, 125 page and 34 browser tests; 4 more browser tests are skipped unless started by hand.

## Strategy

- **Goal:** a coach's words in a meeting become homework that gets followed up.
- **Where AI helps:** finding homework in notes, recaps, spelling, answering questions from the team's own records.
- **Where it doesn't decide:** nothing made by AI is saved until the coach approves it; dates are worked out by code; the app never
  rates, ranks or grades players.
- **Works without AI:** notes, homework, calendar, chat and film keep working with AI off.
- **Next step: a small test.** Two or three coaches do the same short task with made-up notes. Watch for: do they finish
  without help, how many AI suggestions do they correct, and would they use it again? Build the next roadmap item from that.
- **Not yet:** results from real coaches.

## Cloud readiness

| Ready | Limit |
|---|---|
| One container runs everything; every push builds it and starts it ([Dockerfile](../Dockerfile)) | One server only: live chat is kept in that server's memory |
| Settings and keys come from the server's environment, never from the code | Whoever runs it must set them ([installation.md](installation.md)) |
| `/healthz` tells the host the app is up; HTTPS and secure cookies with one setting | The free demo sleeps when nobody uses it and needs up to a minute to wake |
| A checked backup by command, or every day with `BACKUP_DAILY=1` | It must be turned on, and a copy kept on another device |
| SQLite, enough for one team | PostgreSQL can be set but has not been tested |

The free demo's disk is wiped at every restart. That is fine for made-up data and wrong for a real team.

## API connectivity

- The AI key stays on the server. The browser talks only to the app.
- When Aivana is busy, down, out of tokens or refuses the key, the coach gets a plain message and keeps the note.
- AI spending can be capped by the coach (budget) and by the server (hard limits).
- Every route is listed in [api-reference.md](api-reference.md) and checked for who may call it.
- **Settings → System check** shows whether the connection works, without making an AI call.
- Calendar: `.ics` export. **Not yet:** Google or Outlook sync, a second AI service, access for other programs.

## Trust

- **You can check it:** answers link to the notes they came from, and AI text is labelled.
- **You stay in control:** review before saving, undo, Private mode on by default.
- **Data is protected:** encryption, access rules on the server, names replaced by codes, health sentences held back.
  Details and limits: [privacy-and-security.md](privacy-and-security.md).
- **It says what it can't do:** accuracy results and their limits are in [assistant-accuracy.md](assistant-accuracy.md) and
  [extraction-benchmark.md](extraction-benchmark.md).
- **You can see who did what:** the activity log in Settings lists sign-ins and what coaches opened, changed or shared.
- **Not yet:** an independent security review, approval for real student data.
