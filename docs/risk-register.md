# Risk register

[Back to README](../README.md) · [Privacy and security](privacy-and-security.md)

What could go wrong when a team uses Falcon Follow-up, how serious it would be, and what the app does about it.
**These are risks of the app. The app has no risk score for players, and none should be added.**

## How the level is set

Likelihood (1 unlikely, 2 possible, 3 likely) × harm (1 small, 2 serious, 3 severe). 1-2 is **Low**, 3-4 **Medium**,
6-9 **High**. The numbers are the developer's own judgement on 2026-12-20, with today's controls in place. They are not
measured, and no outside expert has reviewed them. They assume a team using real AI and real notes, not the public demo.

| # | Risk | Likelihood × harm | Level | What the app does today | What is left |
|---|---|---|---|---|---|
| 1 | Student data is used without the legal checks a school needs | 2 × 3 = 6 | **High** | Made-up data only in the repository and demo; the limits are written down | Not designed for FERPA or HIPAA. A school must approve it before any real use |
| 2 | A security hole nobody has found | 2 × 3 = 6 | **High** | Automatic access tests on every route, dependency and secret scans | No independent security review |
| 3 | Data is lost (broken disk, lost encryption key) | 2 × 3 = 6 | **High** | A checked backup by command, or every day with `BACKUP_DAILY=1`; Settings warns when it is missing or a week old | Someone must turn it on, keep a copy on another device, and keep the key safe |
| 4 | A health detail reaches the AI service | 2 × 2 = 4 | Medium | Private mode is on by default; health and insurance sentences are taken out of every AI feature | The filter goes by words and can miss some; typed questions and page photos are not filtered |
| 5 | The AI gets a player, task or date wrong | 2 × 2 = 4 | Medium | Nothing is saved until the coach approves it; dates are worked out by code; unknown names are flagged | A coach in a hurry can approve a mistake |
| 6 | Speech is heard wrong, or given to the wrong speaker | 3 × 1 = 3 | Medium | The coach checks the words and names before saving | Not tested with real voices |
| 7 | Someone is recorded without agreeing | 1 × 3 = 3 | Medium | A consent box must be ticked before recording; the recording stays in the page and is thrown away | The box can't prove that everyone agreed |
| 8 | Voice goes to the browser's speech service (Google or Microsoft) | 3 × 1 = 3 | Medium | The coach's and the player's voice pages say so; typing avoids it | Not covered by Private mode |
| 9 | A shared computer shows one person's notes to another | 1 × 2 = 2 | Low | Signing out deletes an unsaved note; a draft is never shown to another account | Closing the browser without signing out leaves the draft there |
| 10 | A player opens another player's data | 1 × 2 = 2 | Low | Checked on the server and tested for every route | Every coach on the team sees everything; the activity log shows who opened what |
| 11 | The app judges a player's character | 1 × 2 = 2 | Low | The AI is told never to judge or rate a person; the coach reviews every record | A coach can still write a judgement in a note |
| 12 | AI costs run away | 1 × 1 = 1 | Low | A token budget, server limits that Settings can't lift, and no AI calls in the demo | The coach has to set the budget |

## Before any real team uses it

1. Get the school's approval for student data (risk 1).
2. Have someone independent check the security (risk 2).
3. Turn on `BACKUP_DAILY=1`, try a restore once, and store the encryption key somewhere safe (risk 3).
4. Test voice notes with people who agreed to it: [volunteer-voice-test.md](volunteer-voice-test.md) (risk 6).

Review this page when a feature sends data somewhere new, or before the app is used by a real team.
