# Third-party notices

Falcon Follow-up uses these third-party components. They keep their own owners and licences.

## Shipped to visitors' browsers (online demo, speaker grouping)

The Docker build downloads these from their original sources, checks their SHA-256 sums (`scripts/get_speaker_models.py`)
and serves them with a credits file at `/speaker-models/NOTICE.txt`.

- **ONNX Runtime Web 1.22.0**, MIT licence, (c) Microsoft Corporation. https://github.com/microsoft/onnxruntime
- **Silero VAD (v4)**, MIT licence, (c) Silero Team. https://github.com/snakers4/silero-vad
- **CAM++ speaker-embedding model trained on VoxCeleb**, from WeSpeaker (https://github.com/wenet-e2e/wespeaker),
  ONNX export distributed by k2-fsa/sherpa-onnx. WeSpeaker's VoxCeleb models follow the dataset's licence,
  [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/). Changed by this
  project: converted to 8-bit weights (int8).
  - H. Wang et al., "WeSpeaker: A research and production oriented speaker embedding learning toolkit", ICASSP 2023.
  - H. Wang et al., "CAM++: A Fast and Efficient Network for Speaker Verification Using Context-Aware Masking",
    INTERSPEECH 2023.
  - VoxCeleb: J. S. Chung, A. Nagrani, A. Zisserman, "VoxCeleb2: Deep Speaker Recognition", INTERSPEECH 2018;
    A. Nagrani, J. S. Chung, A. Zisserman, "VoxCeleb: a large-scale speaker identification dataset", INTERSPEECH 2017.
    https://www.robots.ox.ac.uk/~vgg/data/voxceleb/

## Server and build

Licences as stated in each package's own metadata or licence file (checked 2026-12-15):

| Component | Licence | Used for |
|---|---|---|
| Django, Django REST framework, asgiref, dj-database-url, python-dotenv, scikit-learn, joblib, threadpoolctl | BSD-3-Clause | Server |
| Channels, Daphne, sqlparse | BSD | Server |
| NumPy, SciPy | BSD-3-Clause (NumPy also bundles 0BSD, MIT and Zlib parts) | Server |
| cryptography | Apache-2.0 OR BSD-3-Clause | Server |
| WhiteNoise, argon2-cffi, django-axes, Twisted, Autobahn | MIT | Server |
| psycopg (`requirements-postgres.txt` only) | LGPL-3.0-only | Optional PostgreSQL driver, used unmodified |
| pytest (MIT), pytest-django (BSD) | as shown | Tests only |
| Vite, @vitejs/plugin-react, Sass, React type definitions | MIT | Build only; not shipped in the page |
| TypeScript | Apache-2.0 | Type checks only; not shipped in the page |
| Playwright | Apache-2.0 | Tests only |
| @axe-core/playwright | MPL-2.0 | Accessibility tests only |

The built page includes React and React DOM (with its scheduler), MIT licence, (c) Meta Platforms, Inc. and affiliates
(https://github.com/facebook/react), and no other third-party library except the speaker-grouping files listed above.

## Not the team's work

- Aivana is a third-party AI service; its name belongs to its owner.
