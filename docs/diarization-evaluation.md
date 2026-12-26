# Speaker grouping from one microphone: prototype evaluation

Date: 2026-12-14. **Status: first evaluated as a separate prototype; since 2026-12-14 it is in the app's Voice tab (Experimental).** The prototype code, test
audio, downloaded models and raw results are kept outside this repository; the file names below refer to that folder.

## The short answer

- **It works in the browser, on this machine, on synthetic voices.** On a held-out test set of 11 synthetic
  conversations, the browser version groups speakers with a **5.3% diarization error rate** (DER), and finds the
  **right number of speakers in 11 of 11** recordings. I measured this in Edge 158 and Chrome 159.
- **It runs in the page.** No audio or voice data leaves the browser. The speaker embeddings live only in memory
  while it runs and are dropped afterwards, so no voiceprints are stored.
- **Visitors install nothing.** It is plain JavaScript plus onnxruntime-web and two model files, about 20 MB on the
  first visit (the browser can cache them). It needs no special server headers.
- **Speed:** about **0.06 × real time** on this PC, so a 5-minute meeting takes about 20 s. With the CPU slowed 4×
  in Edge DevTools (an emulation, not a real phone) it took about 2 minutes.
- **Not yet tested:** real human voices, real phones, Firefox and Safari, and how well the groups line up with
  transcript lines in the app.

## What was tested

### The test set (synthetic, made here)

Three Windows voices read made-up coaching lines: Microsoft David (male), Zira (female) and Mark (male, OneCore).
The script lives in `tools/make_set.py`. The clips are mixed into 11 scenarios with exact ground truth (RTTM). I
built two copies with different random seeds: `set` (used for tuning) and `set_heldout` (used only to check).

| Scenario | What it tests |
|---|---|
| A two_clean | 2 speakers (male, female), clean turn-taking |
| B three_clean | 3 speakers, including 2 male voices |
| C quick_backchannel | 3 speakers, 0.05–0.4 s gaps, many "Yeah." / "Okay." |
| D interruptions | 40% of turns start 0.2–0.6 s before the other person ends |
| E heavy_overlap | 60% of turns overlap by 0.6–1.5 s |
| F / G noise | background noise plus far-away mumbling at 15 dB and 5 dB SNR |
| H room_echo_noise | room echo (0.45 s) plus noise at 10 dB |
| I one_speaker | one voice only (it must not invent a second person) |
| J two_men | David and Mark only |
| K long_meeting | 4.9 minutes, 120 turns, echo, noise, overlap, backchannels |

The scorer (`tools/der.py`, my own) works on 10 ms frames, counts overlapping speech, leaves out a 0.25 s collar
around boundaries (the usual NIST setup), and maps groups to speakers with the Hungarian algorithm.

### Two pipelines compared

1. **sherpa-onnx's built-in diarization.** pyannote segmentation 3.0 plus an embedding model plus fast clustering.
   It is available as a ready-made browser build (v1.13.7, 46 MB), so no Emscripten toolchain was needed.
2. **A simpler pipeline I wrote.** Silero VAD finds speech, which is cut into 1.5 s windows (0.75 s hop). CAM++
   computes a speaker embedding per window. Average-linkage clustering with cosine threshold 0.45 follows. Groups
   with less than 6% of the speech (or under 2 s) are folded into the nearest group. Finally there is a 10 ms vote
   and smoothing.

### Results, native (Python, one thread)

Held-out set, mean DER over 11 scenarios:

| Pipeline | Embedding model | Mean DER | Right speaker count |
|---|---|---|---|
| Built-in, threshold 0.6 | CAM++ (English) | 25.2% | 9/11 |
| Built-in, told the true number of speakers | CAM++ | 22.6% | 11/11 |
| **Windows + clustering** | **CAM++** | **5.3%** | **11/11** |
| Windows + clustering | TitaNet-small | 5.9% | 11/11 |

The built-in pipeline mostly merged the two male voices. On scenario B, David and Mark landed in one group, even
though the same models separate them easily on clean clips: cosine similarity is about 0.85 for the same voice and
about 0.30–0.40 for David against Mark. The loss happens in the pipeline's short-window segmentation, not in the
voices themselves.

### Results, browser (the actual JavaScript)

`web/app/speaker-groups.js` uses onnxruntime-web 1.22 (WASM, 1 thread) and my own Kaldi-style fbank. It matches
sherpa-onnx's features at cosine 0.98–0.995.

| Browser | Set | Mean DER | Right count | Mean RTF | Difference from Python reference |
|---|---|---|---|---|---|
| Edge 158, CAM++ fp32 (29 MB) | tuning | 6.0% | 11/11 | 0.058 | 0.00% |
| Edge 158, CAM++ fp32 | held-out | 5.4% | 11/11 | 0.058 | 0.00% |
| Chrome 159, CAM++ fp32 | tuning | 6.0% | 11/11 | 0.057 | 0.00% |
| Chrome 159, CAM++ fp32 | held-out | 5.4% | 11/11 | 0.058 | 0.00% |
| **Edge 158, CAM++ int8 (8.4 MB)** | tuning | 5.7% | 11/11 | 0.060 | ≤3.1% |
| **Edge 158, CAM++ int8** | held-out | **5.3%** | **11/11** | 0.062 | ≤1.0% |

Per scenario (Edge, fp32, held-out set), DER:

| A | B | C | D | E | F | G | H | I | J | K |
|---|---|---|---|---|---|---|---|---|---|---|
| 0.0% | 0.0% | 2.7% | 1.7% | 11.4% | 9.2% | 10.5% | 10.4% | 0.1% | 3.7% | 9.5% |

- **Overlap** (E) is the weakest case. The pipeline gives one speaker per moment, so the second voice in an overlap
  counts as missed speech.
- **Noise and echo** (F, G, H, K) add about 9–10%, mostly from background mumbling being taken as speech.
- **Clean turn-taking, interruptions and backchannels** (A–D, I, J) are at 0–4%.

### Speed, memory, sizes

| Measure | Value |
|---|---|
| 5-minute meeting, Edge, this PC (16 threads available, 1 used) | 20 s (RTF 0.069) |
| Same, Edge with 4× CPU throttling (emulation) | 116 s (RTF 0.40) |
| Model load and compile, local server | 0.6 s (fp32), 1.1 s (int8); 5.9 s with 4× throttling |
| Browser memory added over an idle page (whole process tree, peak) | about 330 MB (Edge), about 400 MB (Chrome) |
| JS heap at the end | 23–24 MB |
| Download: onnxruntime-web runtime | 11.2 MB (wasm) + 70 KB (JS) |
| Download: Silero VAD | 0.64 MB |
| Download: CAM++ int8 / fp32 | 8.4 MB / 29.3 MB |
| **Total first visit (int8)** | **about 20 MB** |
| For comparison, the sherpa-onnx prebuilt diarization bundle | 57.7 MB |

### Licences

| Part | Licence | How checked |
|---|---|---|
| onnxruntime-web 1.22.0 | MIT | its package.json |
| sherpa-onnx (only used for comparison, not needed in the final pipeline) | Apache-2.0 | pip metadata, project docs |
| pyannote segmentation 3.0 (built-in pipeline only, not needed) | MIT (CNRS) | LICENSE file in the download |
| CAM++ (WeSpeaker, VoxCeleb) | Hugging Face tag: Apache-2.0. WeSpeaker docs: follows VoxCeleb, CC BY 4.0. VoxCeleb (KAIST page): CC BY 4.0 **"for research purposes"**; Oxford pages: CC BY-SA 4.0 for metadata | Web pages, 2026-12-15. Re-checked the same day: WeSpeaker's pretrained-model page says its VoxCeleb models follow CC BY 4.0; the VoxCeleb licence text (mm.kaist.ac.kr/datasets/voxceleb/files/license.txt) is CC BY 4.0 with no research-only or non-commercial clause; the KAIST page's "for research purposes" wording and the apache-2.0 tag are the only differences. Used under CC BY 4.0 with attribution, the stricter reading |
| TitaNet-small (NVIDIA) | **not confirmed** (its page returned 401) | not used |
| 3D-Speaker ERes2Net (inside the sherpa bundle) | code Apache-2.0; weights **not confirmed** | not used |
| Silero VAD v4 | MIT (silero-vad LICENSE file; keep the notice) | Read 2026-12-15. The README badge's alt text says CC BY-NC, but the badge itself and the LICENSE file say MIT |

Credits shipped with the models (`/speaker-models/NOTICE.txt`, linked from the Voice tab): ONNX Runtime Web (MIT),
Silero VAD (MIT), and CAM++ from WeSpeaker under CC BY 4.0 with the int8 change noted, citing the WeSpeaker and CAM++
papers and the two VoxCeleb papers the licence text asks for.

## What this means for the app

### How it fits (built 2026-12-15, Experimental)

The Voice tab uses the browser's speech recognition. Chrome sends that audio to Google, and Edge sends it to
Microsoft; the app already says so. That gives text and a time per line, but **no audio**. With grouping turned on
(and consent ticked for that recording), the page also records the microphone itself (`voice-recorder.js`, an
AudioWorklet at 16 kHz). That recording never leaves the page.

When the coach stops:
1. The models load once, with a progress bar (`speaker-worker.js`, a Web Worker, so the page stays responsive).
2. The groups are computed (`speaker-groups.js`: the same steps as `pipeline_ref.py`; its features are checked
   against the Python reference in `speaker-groups.test.js`).
3. Each transcript line gets the group that overlaps it most (`alignLines`). Lines are kept one per dictated piece,
   with a start and end time.
4. The coach sees "Speaker A, Speaker B, …", names each group once (roster, Coach, Other or a typed name), can move
   any single line to another speaker, and can merge two speakers that are one person. A line the coach tapped by hand keeps the coach's tag.

If anything fails (no models, no microphone, too short, the coach skips), the words are kept as ordinary text.

**Browser check (Edge, fake microphone playing held-out synthetic meetings, real models, stand-in speech-to-text):**
three clean voices 30/30 lines right, three voices with interruptions 25–26/30 (varies between runs), two similar men's voices 22/24; the
right number of groups each time; no request left the site; saved lines carry no voice data.

### Not yet done or tested

- **Real people.** Synthetic voices are cleaner and more consistent than people. Accuracy on real coaches and players
  in a real room is unknown. Next: the volunteer test in [volunteer-voice-test.md](volunteer-voice-test.md).
- **Real dictation timing.** The browser check replaced speech-to-text with exact times. Real Web Speech results
  arrive a little late, so lines near a speaker change may land in the wrong group. Not yet measured.
- **Phones, Firefox and Safari:** not tested (Firefox is not installed here, and there is no phone). The option is
  hidden where the browser lacks the needed audio features.
- **Overlapping speech** keeps only one speaker per moment.
- **Settings** (threshold 0.45, 6% minimum share) were tuned on synthetic voices. On real voices they may need a
  "fewer / more speakers" control.
- **Licence:** CAM++ is used under CC BY 4.0 with attribution (see Licences above); the project owner decided on
  2026-12-15 to include it in the online demo after that check. The models are not committed to the
  repository: the Docker build downloads them from their original sources and checks their SHA-256 sums.

## Files

- `tools/make_set.py`, `tools/speak.ps1`: make the synthetic test set.
- `tools/der.py`: scorer.
- `tools/run_native.py`: sherpa built-in pipeline.
- `tools/run_windows.py`: my pipeline, using sherpa parts.
- `tools/pipeline_ref.py`: my pipeline in numpy + onnxruntime, the reference for the browser.
- `tools/fbank_check.py`, `tools/fbank_variants.py`: feature matching.
- `tools/voice_similarity.py`, `tools/confusion.py`: diagnosis.
- `web/app/speaker-groups.js`: the browser version.
- `web/app/bench.html`, `tools/bench_browser.mjs`, `tools/measure.py`, `tools/score_browser.py`: browser bench.
- `results*/`: raw JSON for every run in this report.
- `downloads/`, `models/`: downloaded builds and models, plus the int8 model I made.

## Automatic speaker count: 1 to 5 speakers (2026-12-15)

**Question:** does the app's pipeline find how many people spoke, with nobody typing the number in?
The clustering already does this: it keeps merging the most similar voice groups and stops when the closest pair is
less similar than 0.45, so the number of groups comes from the voices. Nothing was retuned for this test.

**Test set** (synthetic, not real people): 69 conversations (95 minutes) per set, a tuning set and a held-out set
built with different random seeds. Only three Windows voices are installed (David, Zira, Mark), so two more were
made by speed perturbation (David ×1.15, Zira ×0.87), the usual way speaker-recognition training makes new
pseudo-speakers. Their CAM++ similarity to the original voice is 0.53 and 0.47 on average (same voice: 0.83–0.86).
Conditions: 5 conversations each with 1, 2, 3, 4 and 5 speakers (about 30–160 s), and 4 each of noise at 15, 12
and 5 dB, room echo with noise, heavy overlap, short meetings (14–19 s and 24–29 s), quick turns with backchannels,
one dominant speaker, three male voices, and two female voices.

**How it ran:** the app's own Web Worker (`frontend/src/speaker-worker.js` with `speaker-groups.js`) in Edge 158,
int8 CAM++, one thread, on one Windows laptop. Scored with the prototype's DER scorer (10 ms frames, 0.25 s
collar, overlap counted). Scripts: `diarization-prototype/tools/make_count_set.py`, `tools/count_bench/`.

**Held-out results:**

| Group | Conversations | Right count | Too many / too few | Mean count error | Mean DER | Median DER | Confusion | RTF |
|---|---|---|---|---|---|---|---|---|
| 1 speaker | 5 | 5/5 | 0 / 0 | 0.00 | 0.1% | 0.0% | 0.0% | 0.069 |
| 2 speakers | 5 | 5/5 | 0 / 0 | 0.00 | 0.0% | 0.0% | 0.0% | 0.061 |
| 3 speakers | 5 | 5/5 | 0 / 0 | 0.00 | 0.0% | 0.0% | 0.0% | 0.060 |
| 4 speakers | 5 | 5/5 | 0 / 0 | 0.00 | 0.3% | 0.0% | 0.0% | 0.061 |
| 5 speakers | 5 | 5/5 | 0 / 0 | 0.00 | 0.2% | 0.0% | 0.0% | 0.061 |
| **All count conversations** | 25 | 25/25 | 0 / 0 | 0.00 | 0.1% | 0.0% | 0.0% | 0.062 |
| 4 speakers + noise 12 dB | 4 | 4/4 | 0 / 0 | 0.00 | 7.8% | 7.6% | 1.8% | 0.087 |
| echo + noise 10 dB | 4 | 3/4 | 1 / 0 | 0.25 | 13.3% | 10.3% | 6.1% | 0.086 |
| heavy overlap | 4 | 4/4 | 0 / 0 | 0.00 | 12.0% | 12.0% | 0.4% | 0.070 |
| noise 15 dB | 4 | 4/4 | 0 / 0 | 0.00 | 7.6% | 7.0% | 1.4% | 0.085 |
| noise 5 dB | 4 | 4/4 | 0 / 0 | 0.00 | 11.4% | 11.9% | 2.4% | 0.085 |
| one speaker dominates | 4 | 4/4 | 0 / 0 | 0.00 | 0.6% | 0.6% | 0.0% | 0.062 |
| quick turns + backchannels | 4 | 4/4 | 0 / 0 | 0.00 | 1.1% | 1.4% | 0.8% | 0.068 |
| short ~20 s, 2 speakers | 4 | 4/4 | 0 / 0 | 0.00 | 0.0% | 0.0% | 0.0% | 0.060 |
| short ~30 s, 3 speakers | 4 | 4/4 | 0 / 0 | 0.00 | 0.0% | 0.0% | 0.0% | 0.060 |
| three male voices | 4 | 4/4 | 0 / 0 | 0.00 | 0.3% | 0.2% | 0.0% | 0.064 |
| two female voices | 4 | 4/4 | 0 / 0 | 0.00 | 1.3% | 1.0% | 0.0% | 0.064 |
| **Everything** | 69 | 68/69 | 1 / 0 | 0.01 | 3.2% | 0.1% | 0.8% | 0.068 |

RTF = processing time ÷ audio length (0.06 ≈ 18 s for a 5-minute meeting). Tuning set: also 68/69 right counts, mean
DER 3.0%. Right count over both sets: 136/138 (95% CI 94.9%–99.6%); for 1–5 clean speakers 50/50 (held-out
25/25, 95% CI 86.7%–100%). The two misses were both room echo with noise, where one extra group was found.
**Memory:** peak of the whole test process tree (Node, Edge and its helper processes) 946 MB; an earlier
measurement of what grouping adds over an idle page was about 330 MB.

**In the app, end to end** (fake microphone playing a held-out 4-speaker meeting, stand-in speech-to-text with
exact timing): 4 groups for 4 people, 46/46 lines in the right group. A 27 s 3-speaker meeting: 3 groups, 9/9.

**Limits:** synthetic voices only (three real TTS voices and two made from them), so clean results near 0% DER say
little about real people, phones or real rooms. Not tested: Firefox, Safari, phones, real speech-to-text timing.
Overlap is the weakest case (one speaker per moment), and noise with echo can create an extra speaker, which the
coach can fix with "Same person as…".

## Recording quality: background noise on playback (2026-12-15)

**Cause (most likely).** The recorder asked the browser for echo cancellation and automatic gain, but turned noise
suppression off, so room noise and microphone hiss were kept as they are, and automatic gain can turn them up when
nobody speaks. With the test's fake microphone, automatic gain alone changed little (the "before" row), but together
with noise suppression it raised the hiss in pauses by 7 dB, and it lifted a quiet speaker by 5 dB; a real
microphone in a quiet room is where it usually raises the background most. Playback itself writes the samples unchanged (16-bit WAV),
and the 16 kHz rate only limits the treble; neither adds noise.

**Change.** The browser's own noise suppression on, automatic gain off (`frontend/src/voice-recorder.js`), and one
steady playback volume for the whole recording (at most +20 dB) so a quiet microphone is easy to hear. No new
library, nothing installed, nothing uploaded. Dictation is the browser's own speech service with its own audio
input, so these settings do not change what it hears.

**Test.** 6 synthetic conversations (2 to 5 voices, 28–37 s): room noise (pink noise and distant mumbling) at 5, 10
and 15 dB, microphone hiss at 20 and 25 dB, and two with one speaker 10 or 12 dB quieter. Each was played into Edge's
fake microphone and recorded through the app's real recorder, then grouped by the app's real worker. Settings tried:

| Setting | Background in pauses | Speech level | Speech-to-background | Distance to clean voice (LSD, lower is better) | Right speaker count | Mean DER |
|---|---|---|---|---|---|---|
| Before (suppression off, auto-gain on) | +0.1 dB | +0.6 dB | 15.0 → 15.5 dB | 16.8 → 16.3 dB | 5/6 | 4.0% |
| Suppression on, auto-gain on | -7.7 dB | +0.2 dB | 15.0 → 22.8 dB | 16.8 → 13.4 dB | 5/6 | 3.5% |
| **After: suppression on, auto-gain off** | -14.1 dB | -1.3 dB | 15.0 → 27.7 dB | 16.8 → 13.1 dB | 5/6 | 3.3% |

Background and speech levels are relative to the file played in. Quiet speaker, relative to the others (0 = unchanged):
before -1.3 dB, +5.2 dB; after -2.7 dB, -0.8 dB. Before, automatic gain lifted one quiet
speaker by 5 dB along with the noise; after, quiet speakers stay within 3 dB of where they were. Keeping automatic
gain with noise suppression made hiss louder in pauses (+7 dB on the hiss recording), which is why it is off.
The one wrong count (4 of 5 speakers, 10 dB noise) is the same with every setting. The app's 4-speaker browser test
still puts 46/46 lines in the right group with the new setting.

**Limits.** Synthetic voices and noise, one browser (Edge) and its fake microphone. Browser noise suppression
differs between browsers and devices, and a real room or phone microphone may behave differently; without automatic
gain a far-away microphone records more quietly (the steady playback volume makes up for it when listening back).
