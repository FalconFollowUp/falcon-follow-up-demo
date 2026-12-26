# Changelog

Dates are when the work was committed. The current version is on the `public-demo` branch; the hackathon submission is
on `main`.

## Unreleased: consolidation (December 2026)

- **System check** in Settings: what is connected, protected and backed up. `python manage.py backup` makes one checked copy
  of everything the team saved, and `BACKUP_DAILY=1` does it every day.
- **Activity log** in Settings: who signed in, and which notes and pages coaches opened, changed or shared. No text is kept.
- Privacy: the setting that keeps health and insurance sentences on this computer now covers every AI feature, not only
  Find homework. Signing out removes an unsaved note from the browser, and another account never sees it.
- **First pages built with React and TypeScript:** every player page except *Chat*, with the same content and
  behaviour. Chat and the coach side are still plain JavaScript, and the coach side doesn't load React.
- **Voice typing in the player's notes keeps what you type while it listens;** the next spoken words used to replace it.
- **Online demo:** the large "Demo" box is now a small label that opens when clicked. It used to hide menu items and
  buttons on laptops (the coach's *Chat* and *Team & invites*, the player's *Sign out*).
- **Voice notes:** *Pause* and *Resume*, moving bars that show the microphone hears you, and an early warning when it
  doesn't. Each microphone problem now says what to do. Leaving the note stops the recording and keeps the words, a
  recording can no longer land in another note, and the phone screen stays on while recording where the browser allows it.
  *Use it and make a Recap* does both in one press.
  On a computer whose sound system never starts, dictation still works instead of waiting for ever.
- **Talk in Ask Aivana:** ask out loud, hear the answer and go on with the next question, one turn at a time. The answer
  is the one shown on screen, read by a voice on your own device. Changes are never made by voice. Tested with stand-ins
  for speech, not yet with real voices.
- **Recap:** the result now scrolls into view. *Send homework to review* also brings whole-team homework and names that
  are not on the roster; before, they were left out without a word. Saving stays off until each one has a player.
  Ticking who was there no longer clears those cards.
- **Home:** the right column no longer runs off the edge on laptop screens.
- **Recap:** past practices ("met with Jordan after practice") and "the quick game" are no longer offered as calendar
  events. On phones, *Send* in Chat is no longer covered by the *Quick note* button.
- **Chat is now built with React** for coaches and players, so the whole player app is. A message you are typing is no
  longer erased when a new one arrives.
- **The coach page opens with fewer requests** (21 data requests down to 16): nothing is loaded twice, the chat people
  list loads when Chat is opened, and notifications use one database lookup instead of one per item. In the online demo
  an open page no longer checks for new chats every 5 seconds.
- **Online demo: every blocked action says why it is off.** *Convert to text* said uploads were off; it now says that
  turning handwriting into text uses live AI. Blocked film deletes used to show nothing, and a blocked video upload left
  an empty film in the library. Player photos are now off too, like the other photos.
- **Coach error messages stay in view** on long pages and can be dismissed. They used to be left at the top, off-screen.
- **Player notes show only Type and Voice.** Pen and Photo, which are coach tools, used to appear crossed out.
- **Every player page has its own address** (`/player/home`, `/player/calendar`, ...): Back, Forward and reload work, and a
  link to a page still opens it after signing in. Coaches who open one get the coach workspace.
- **Player pages start at the top of the screen** and use its full width; short pages used to float in the middle.
- **Online demo: `/coach` opens the coach demo directly**: no button to press, and the player portal is
  not offered in that browser tab. The home page still offers both views. On a normal install
  `/coach` is the sign-in page.
- **Voice: less background noise on playback.** The recorder now uses the browser's noise suppression and no
  longer uses automatic gain, which turned the volume up in every pause; playback has one steady volume. On synthetic
  recordings the background in pauses fell by about 14 dB, voices and quiet speakers were kept, and speaker grouping
  was unchanged (docs/diarization-evaluation.md). Not yet checked with real rooms or other browsers.
- **Recap: Voice transcripts and instructions across sentences.** The "[00:03] Speaker A:" at the start of a
  transcript line is no longer read as a time ("12:03 AM") or as part of the words; "Tomorrow we have a meeting. Be
  sure you all attend that." is understood as one team instruction (a decision, not homework); small talk such as
  "Is everything going well?" is no longer a follow-up; attendance with no event named asks which event and when.
  Tests in `tests/test_recap_instructions.py`. The accuracy evaluation no longer fails on Fridays (its "before Friday"
  case used today's date).
- **Recap: coaching instructions first, team-wide instructions, missing details asked for.** Both the code-only recap
  (public demo, no AI call) and the Aivana recap now leave greetings and introductions out of the summary, treat
  "everyone / all players / the team" as an instruction to the whole team, keep events (meetings, practices) as
  decisions rather than homework, give team homework a "Whole team" to-do, resolve "tomorrow" and "next Friday"
  from the note's date, ask for a missing day or time instead of inventing it, suggest telling all players once the
  coach approves (nothing is sent automatically), and show the source sentence under each decision and follow-up.
  Also fixed: "at 3:30" was read as 3:00, and "Coach Taylor" was listed as player Taylor. Tests:
  `tests/test_recap_instructions.py`.
- **Privacy fix: names at the start of a line and accented names are now masked before AI requests.** Prompts are
  JSON text; masking that text directly missed names after a line break and names with accents (written as escapes).
  The JSON is now decoded, masked value by value and written again. On the synthetic privacy set, roster names leaked
  from multi-line notes fell from 28/42 to 0/42 (single-line: 2/42 to 0/42). Regression tests in
  `tests/test_security.py`. Other limits from the privacy evaluation (health word list, contact details) are unchanged.
- **Voice: one recording flow with automatic speakers.** The coach ticks the recording consent, records, stops,
  reviews and saves. After recording, the device estimates how many people spoke (nobody enters a number) and labels
  them Speaker A, B, C…; the coach names each speaker (roster, Coach, Other or a typed name) and every line follows,
  moves single lines, merges two speakers that are one person, edits the words (a line that may hold two voices is flagged),
  and can listen back to the recording on the device (never uploaded or saved). If grouping fails, the words
  are kept as ordinary text. The two-microphone ICA "Separate voices" section and the hand-tapping of speakers during
  recording were removed from the page (the ICA code and route are kept for research). Speaker count evaluated on
  138 synthetic conversations with 1 to 5 speakers (docs/diarization-evaluation.md); not yet tested with real voices.
- **Online demo on phones: a small "Demo information" section instead of the floating banner.** On phones (portrait,
  and landscape with little height) the demo notice is a 36px bar at the top of the page, in the page's normal flow,
  so it never covers the tour, navigation or inputs. Tapping it shows the full notice, the credits, the copyright line
  and "Reset my demo". Larger screens keep the existing banner.

- **Online demo deployed on Render's free plan** at https://falcon-follow-up-demo.onrender.com. The Docker build now
  copies the sample data the page imports (the first deploy failed without it), and CI builds and runs the image with
  the free plan's 512 MB limit. In the demo, the strategy field no longer asks for the left-out university logo, the
  strategy PNG export works without it, and the sign-in page no longer requests images the demo leaves out.

- **Online demo: prepared AI results only, and speaker-model credits.** The demo's Mode is fixed to "Prepared results ·
  no live AI", and the banner says so. CAM++ is credited under CC BY 4.0 (checked against WeSpeaker's and VoxCeleb's
  licence pages) in `/speaker-models/NOTICE.txt`, the Voice tab and `THIRD_PARTY_NOTICES.md`.

- **Online demo: a private copy per visitor.** "View as coach" / "View as player" now gives each browser its own
  copy of the made-up team (a small SQLite file), so visitors never see each other's changes. "Reset my demo" in the
  banner restores it. At most 40 copies, each deleted after 2 hours unused and at every reset; chat polls instead of
  using a WebSocket. Tested locally (Django tests and an Edge check with two visitors); not deployed.

- **Speaker grouping in the Voice tab (Experimental, opt-in, on the coach's device).** The page records the
  microphone locally, groups voices in a Web Worker (Silero VAD + CAM++ with onnxruntime-web), and gives each dictated
  line a "Speaker N" group that the coach names. Consent is asked for every recording; no audio or voice data is
  uploaded or stored. Models are set up with `scripts/get_speaker_models.py` (free, pinned SHA-256, not committed);
  the Docker build fetches them the same way, so the online demo has them. Tested on synthetic voices only: Edge browser test 30/30, 25–26/30 and 22/24 lines in
  the right group. Volunteer test kit: `docs/volunteer-voice-test.md`, `scripts/score_voice_groups.py`.

Focus: make what exists reliable, tested and documented. No large new features.

**Added**
- Security and isolation test suite: every route checked for visitors, players and the coach; cross-player isolation;
  zero Aivana calls with Private mode on, on all 8 AI routes; no player names in AI payloads; encryption at rest; accuracy replay.
- Browser tests (Playwright) for the coach and player workflows and the phone layout.
- GitHub Actions CI: backend, frontend, browser tests, pip-audit, npm audit and a gitleaks secret scan, with no secrets.
- "Check who this is about": marks a draft whose quote is about a different player.
- Privacy settings: health and insurance sentences stay on the server before extraction (on by default); unapproved drafts
  can be deleted after a set number of days (off by default).
- Content Security Policy on the app page; a limit on wrong invite codes.
- Documentation: installation (tested on Windows from a clean clone), features with their tests, architecture, AI extraction,
  API reference, database, privacy and security, testing, roadmap, hackathon; this changelog, SECURITY.md and CONTRIBUTING.md.

**Changed**
- The review screen no longer shows the AI's confidence as green, amber or red. Measured on the saved run, "high" was right
  only 60% of the time, so the colours suggested more certainty than there was. A draft now says **Check this** only when
  there is a reason (a warning, a low label, or "Check who this is about").
- Accessibility: text colours darkened to meet WCAG AA contrast; buttons and badges named by their visible text. An
  axe-core scan of every page is part of the browser tests and finds no problems.
- The sign-in page said "Never shared with AI"; it now says what is true: Private mode is on by default.
- One name everywhere: Falcon Follow-up, a football coaching and player development workspace.
- Ask Aivana skips records with a health or insurance topic, as the player app and the preparation brief already did.
- The online demo encrypts its made-up data with a fresh key at every start.
- Tests no longer read the keys in a local `backend/.env`.

**Fixed**
- Find homework with Private mode on now falls back to code-only drafts instead of an error.
- Quick page switches in the player app could show the wrong page.
- Unused code left from the FastAPI-to-Django move was removed.
- The coach home no longer shows an old red "Configure backend/.env" notice. Whether AI is available is shown in the header.
- The Voice tab now says plainly that Chrome sends dictation audio to Google and Edge to Microsoft, and that typing
  keeps everything local. Private mode does not cover browser dictation; docs/privacy-and-security.md says so.
- The player menu no longer shows "Health — soon"; the page is on the roadmap.
- Calls and the two-microphone voice split are marked experimental, and the split says it gives audio tracks, not text.
- **The app no longer grades players.** Film "Quick grade" is now "Play checks": ✓ did the assignment, ✗ missed it, and
  what happened, with a "go over together" list instead of a percentage and an 80% target. Technique/Effort marks are no
  longer shown. Skill checks are written observations instead of 1–5 scores. Film packs never show a grade. "Attitude"
  is no longer a program standard. Ask Aivana and the preparation brief are told never to grade, rank or compare
  players. Older numbers stay in the database; nothing was deleted.
- **Repository clean-up (new commit, history unchanged).** Removed the organizers' e-mails and hackathon PDFs
  (`sources/`), the coding-assistant notes and build prompts (`AGENTS.md`, `AGENTS_SALMA.md`,
  `docs/build-prompt.md`, `docs/film-room-prompt.md`), and the personal support addresses. The Help page's support
  address is now set at build time (`VITE_SUPPORT_EMAIL`); with none set, the card is hidden. Team credits unchanged.
- **$0 budget safeguards.** Hard AI token limits can be set only in the server's environment
  (`AI_HARD_LIMIT_TOKENS`, `AI_DAILY_LIMIT_TOKENS`). They stop calls before anything is sent, cannot be raised from
  Settings, and fail closed. The online demo blocks every AI call unless the server explicitly allows it with both
  limits set; `render.yaml` keeps it off. DEPLOY.md says never to add a payment method, so Render suspends instead
  of billing at its free limits.
- Speaker grouping from one microphone was evaluated as a separate browser prototype on synthetic voices
  (docs/diarization-evaluation.md). It is not part of the app yet.
- Four low-contrast spots found when more data is on screen were fixed; video players from YouTube and Vimeo are left out
  of the accessibility scan (third-party pages).

**Docs**
- Screenshots of the demo (desktop and phone, made-up data) in `docs/screenshots/`, with the script that makes them.
- A 3 to 5 minute demo video plan in `docs/demo-video-plan.md`.

## Earlier in December 2026

- Online demo mode for a free Render deployment: made-up data reset nightly, locked down, Private mode forced on.
- Phone and tablet layout; Type, Voice, Pen and Photo switcher in notes.
- Out-of-tokens handling: friendly AI-off messages, a token budget that stops calls, notices at 80% and 95%.
- Guided tour per account.

## November 24–26, 2026: Django version

- Moved from FastAPI to Django 5 area by area, then removed the temporary bridge.
- Coach and player accounts with Argon2 passwords, invites, sessions with CSRF, sign-in limits, server-side access rules.
- Player app: own homework, calendar, private notes, shared film and boards.
- Team chat with groups, block and report; voice and video calls between browsers.
- Encryption at rest, Private mode, and name codes before any AI call.
- AI usage card and token budget. Import of the original database.

## November 20–21, 2026: hackathon submission (`main`)

- Meeting notes to coach-approved records with Aivana structured output; source quotes, date rules and group fan-out in code.
- Player timelines, homework board, Ask with sources, streamed preparation brief.
- Notebook, schedule, film room, playboard and strategy boards.
- Photo-to-text, voice dictation, calendar export, and a known-answer extraction benchmark.
