# Commercial website cutover (WP-WEB01)

The first Cloudflare release is a repack of the deployed GitHub Pages tree. GitHub
reported a successful build on 2 December 2026 at 11:20:12 UTC from `gh-pages`
at `/` (branch publishing, custom domain `www.ryandynamics.com.au`, HTTPS enforced).

| Identity | Commit or tree |
| --- | --- |
| Website source | `47e7fc4ce46fdbcc0bc6f967905cb673d0f5f6cf` |
| Shared theme 0.3.0 | `55c7c886e6e6d97fa5424f27a2addefd98b465db` |
| GitHub Pages publication | `73c4c13470a2b1d5ce83de7fb1340307823c1eb8` |
| Published Git tree | `582a32fdff46f03582762f8f0b0f2419b9392e50` |

## Package and verify locally

Run from the isolated website checkout with Node 24, Git and tar. The website
continues to use the local Bundler/Jekyll build and the pinned sibling theme.
The first migration upload uses the committed generated tree so a new Jekyll
timestamp, image encoder or unpublished source change cannot enter the release.

```powershell
node scripts/pages.mjs package
node scripts/pages.mjs verify
node scripts/pages.mjs compare-live
npm.cmd exec --yes --package=wrangler@4.171.0 -- wrangler pages dev .deploy/wp-web01-rc2/upload --ip 127.0.0.1 --port 8789 --compatibility-date 2026-12-01
# In a separate terminal
node scripts/pages.mjs verify-http http://127.0.0.1:8789
```

Packaging requires a fresh release directory. Keep the existing evidence when
rehearsing again and use a fresh checkout of this branch. The manifest identifies
every file in the GitHub archive and upload directory. The upload omits the
GitHub control files `CNAME` and `.nojekyll` and adds `_headers` and
`_redirects`. All other published file bytes are preserved, including
`redirects.json`, SEO files, form configuration and redirect stubs.

The 31 published legacy paths and five additional explicit `.html` aliases
return HTTP 301 directly to their existing destinations in the emulator.
GitHub serves legacy HTML redirect stubs with HTTP 200. Other HTML URL
normalisation, response caching and TLS headers follow the hosting platform.
The configured headers add MIME sniffing protection and noindex for the
proposed Pages project host and WP-WEB01 preview alias. Keep platform preview
noindex on hashed deployment URLs and verify it after upload. The migration
introduces no CSP or cache override. Formspree and reCAPTCHA retain their
published configuration.

The live comparison found 513 exact bodies and 45 UTF-8 text bodies with
line-ending differences only. The live custom 404 also matches after
line-ending normalisation. The Pages emulator returned 537 exact bodies,
passed all 36 redirect checks and served the exact custom 404. The local
Lighthouse homepage scores (performance, accessibility, best practices, SEO)
were 96/100/100/100 on mobile and 100/100/96/100 on desktop.
The browser verifier matched all 57 screenshots across 19 routes at 390, 850
and 1440 px and passed navigation, gallery, filtering and enquiry validation.
The independent Jekyll rebuild passed output validation. Compared with the
published tree, it has 46 line-ending changes, a new feed timestamp and no
`.nojekyll` marker, which the GitHub publisher adds separately.

The existing browser verifier accepts `--website-only`. For the comparison,
populate `.theme-validation/before` with the extracted `github-pages` tree and
`.theme-validation/after` with the upload tree, install the locked npm
dependencies, and set `CHROME_PATH` to the existing Chrome binary. Run
`node scripts/verify-theme-browser.mjs --website-only`. The verifier blocks
third-party requests and exercises invalid form submission locally.

## Preview deployment approval gate

Proposed Cloudflare configuration is a separate Free Pages Direct Upload
project named `ryandynamics-website`, production branch label `main`, preview
label `wp-web01`, and static directory `.deploy/wp-web01-rc2/upload`. Use the
existing Cloudflare account. Confirm project-name availability and authorisation
before creation. Choose the name before packaging if it differs, so the preview
host headers and HTTP verifier agree.

After owner approval, run these commands with an authorised Cloudflare
credential context. The first creates the project and the second uploads a
preview. Attach no custom domains at this gate.

```powershell
node scripts/pages.mjs verify
# Proceed only if verification succeeds, then create the project once.
npm.cmd exec --yes --package=wrangler@4.171.0 -- wrangler pages project create ryandynamics-website --production-branch main
npm.cmd exec --yes --package=wrangler@4.171.0 -- wrangler pages deploy .deploy/wp-web01-rc2/upload --project-name ryandynamics-website --branch wp-web01 --commit-hash 47e7fc4ce46fdbcc0bc6f967905cb673d0f5f6cf
node scripts/pages.mjs verify-http https://wp-web01.ryandynamics-website.pages.dev
```

Record the deployment URL and ID. Verify the preview alias and hashed URL,
canonical and SEO responses, legacy destinations, MIME types and real-browser
assets. Inspect the enquiry form and thanks route. A Formspree test submission
requires separate approval. Promotion, custom domains and DNS are later gates.
When production is authorised, the equivalent initial production upload uses
`--branch main` with the same verified artifact and commit hash.

## Recovery

Independent local copies are in
`D:\Projects\Personal\rd-website-recovery-wp-web01\`. Keep
`github-pages.zip`, `cloudflare-pages.zip`, `manifest.json` and
`SHA256SUMS.txt` together. The GitHub ZIP is the original
generated tree, including its two GitHub control files. The Cloudflare ZIP
contains the standalone upload root. Extract it into a fresh directory and
compare its files with the manifest before using it as a Wrangler deploy
directory.

During a later DNS cutover, keep the current GitHub Pages build and capture
the apex A records and the `www` CNAME before changing them. If origin rollback
is needed while GitHub Pages is still active, verify its custom-domain binding
and TLS before restoring those records. After the repository becomes private,
use a retained successful Cloudflare production deployment or the independent
upload archive. A preview is ineligible as a Pages production rollback target.
Keep Tools, the separate .com mailbox and notification DNS out of the cutover.

## Workspace handover

The proposed root is `D:\Projects\Ryan-Dynamics\`, subject to separate
relocation approval. Preserve current checkout names and the sibling theme
relationship first. Record local-only refs, modified files, artifacts, release
clone origins, and editor or job paths. Update Tools' PARTS dependency path
before its sibling relationship changes. Use Git-aware worktree relocation and
verify worktree registration and release commands from the new paths. Schedule
the API checkout and its worktrees after acceptance and owner handover.
