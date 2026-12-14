# Pages previews

The production site is https://sudoytang.github.io/dsp-rail-sim/.
For a same-repository PR, open the **Pages preview #N** commit status or
visit `https://sudoytang.github.io/dsp-rail-sim/pr/N/` after deployment.

CI uploads the production build of the PR test merge. A successful build
can be previewed even when subsequent tests fail. The publisher runs on
main when PR CI finishes (including the close-only cleanup job), on pushes
to main, or by manual dispatch on main. Each serialized deployment starts
from a fresh main build and adds only current open PRs. Closing a PR or
merging it removes its directory on the next deployment.

The publisher never runs PR code. Only static bundles from this repository's
CI for the matching branch and head SHA are eligible. External forks are
excluded because browser storage and origin permissions are shared across
GitHub Pages paths. Per-PR storage keys avoid accidental overwrites; they
do not provide a security boundary. Only grant push access to trusted people.
All previews on this public site are public.

A missing, expired, oversized (>50 MiB) or stale artifact is omitted. Re-run
the PR CI to regenerate its preview. If publication itself fails, re-run
Deploy to GitHub Pages on main. PRs must be mergeable for pull_request CI.
Vite's relative base keeps asset and worker URLs under each preview path.
