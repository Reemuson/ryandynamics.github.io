# Building and publishing the website

For the WP-WEB01 migration release and preview gate, see
[Commercial website cutover](cloudflare-pages.md).

The site is built **locally** and only the generated static files are published to the
`gh-pages` branch. The source repository is public; the shared theme is private and is
never committed, vendored or packaged here. GitHub Actions is not used to build or deploy.

## Layout

```
Webdev_Ryan-Dynamics/         this repository: content, business features, scripts
Webdev_Ryan-Dynamics-Theme/   private shared theme (sibling checkout)
Webdev_Ryan-Dynamics-Pages/   git worktree of gh-pages, created by the publish script
```

`Gemfile` loads the theme from `../Webdev_Ryan-Dynamics-Theme`. `theme-pin.json` records
the exact theme commit this site was verified against. `scripts/site.ps1` refuses to
build for publication unless the theme checkout is clean and at that commit.

Requirements: Ruby 3.4 with Bundler, Node 24, PowerShell 7, Git, libvips for the image
plugin. Run `bundle install` and `npm install` once.

## Everyday development

```powershell
pwsh scripts/site.ps1 preview      # jekyll serve with live reload; no pin checks
```

Edit content or business code here. To change shared styling, layouts or scripts edit
the theme checkout, commit there, and preview again (no gem rebuild is needed).

## Publishing

1. Commit your work and be on `main` (the migrated source) with a clean tree.
2. The theme checkout must be clean and at the commit in `theme-pin.json`.
3. Publish locally:

   ```powershell
   pwsh scripts/site.ps1 publish
   ```

   This verifies the pin and clean source, builds with `JEKYLL_ENV=production` using
   `_config.production.yml` (no Sass source maps), validates the output, then commits it
   to `gh-pages` in the `Webdev_Ryan-Dynamics-Pages` worktree. It adds `.nojekyll` and
   checks `CNAME`. Nothing is pushed.
4. Inspect the result (`git -C ../Webdev_Ryan-Dynamics-Pages show --stat HEAD`, or serve
   that folder with any static server).
5. Publish explicitly:

   ```powershell
   git -C ../Webdev_Ryan-Dynamics-Pages push -u origin gh-pages   # or: site.ps1 publish -Push
   ```

`validate` runs only the output checks on an existing `_site`. The validator fails on
source maps, `.scss` files, development files (README, package files, Gemfile, scripts,
docs, `theme-pin.json`), local paths, credentials, missing `CNAME`, and unresolved
local links or assets.

Every publish creates a commit, because `feed.xml` embeds its build time.

## Updating the theme

1. Change and commit the theme in its own repository; verify it (see below).
2. In this repository set `commit` (and `version` if it changed) in `theme-pin.json`
   and the version in `Gemfile`, run `bundle lock`, and commit that as one change.
3. Run the verification below before the next publish.
4. After approval, tag the theme `vX.Y.Z` on exactly the pinned commit. The script
   rejects a tag that points elsewhere.

## Verification against a baseline

Use this when the theme, build or dependencies change, not on every publish.

1. Build the currently deployed revision from a clean clone with its own lockfile into
   `.theme-validation/before`.
2. Copy this branch's `_site` to `.theme-validation/after`; build the theme's
   `examples/tools` consumer into `.theme-validation/tools` (baseurl `/preview`).
3. `node scripts/compare-theme-output.mjs` lists every difference; only documented
   ones are accepted. `node scripts/verify-theme-browser.mjs` compares screenshots at
   390, 850 and 1440 px and exercises navigation, galleries, filters and form validation.

## Rollback

Rollback never rewrites history. It restores an earlier published tree as a new commit:

```powershell
git -C ../Webdev_Ryan-Dynamics-Pages log --oneline          # find the good commit
pwsh scripts/site.ps1 rollback -To <sha>                    # commits; does not push
git -C ../Webdev_Ryan-Dynamics-Pages push origin gh-pages
```

If the source change was the problem, revert it in this repository as well.

## Migration sequence (one time)

Normal publication requires the migrated source on `main`, so the order matters. The live
site is served from the last Actions deployment and is untouched until step 5.

1. Merge the migration PR to `main`. The Actions workflow is removed, so the merge deploys
   nothing and the current live site stays up.
2. On `main` with a clean tree and the pinned theme checked out: `pwsh scripts/site.ps1 publish`,
   inspect, then push `gh-pages` (`-Push`, or `git push -u origin gh-pages`).
3. Settings → Environments → `github-pages` → Deployment branches: add `gh-pages`
   (only `main` was allowed, which would block branch-based Pages builds).
4. Record the current Pages settings (`gh api repos/<owner>/<repo>/pages`): custom domain,
   `https_enforced`, certificate state.
5. Switch the source: Settings → Pages → Build and deployment → **Deploy from a branch**,
   `gh-pages`, `/ (root)` (API: `PUT /repos/<owner>/<repo>/pages` with `build_type=legacy`,
   `source[branch]=gh-pages`, `source[path]=/`, repeating `cname` and `https_enforced`).
6. Verify the custom domain and HTTPS again explicitly: Pages API still reports
   `cname: www.ryandynamics.com.au`, `https_enforced: true`, certificate `approved`; the
   site answers over HTTPS, `http://` redirects to HTTPS, and the principal routes, assets
   and contact form configuration match the published output. Never submit a real enquiry.

## Rolling back the whole migration

Rollback of a single publication is `site.ps1 rollback` above. To undo the migration itself,
restore the compatible source tree, the original workflow and the Pages configuration together:

1. Revert the migration merge on `main` (`git revert -m 1 <merge-sha>`), so the Actions-based
   source tree and `.github/workflows/build.yaml` return together. Do not push yet.
2. Switch Pages back: `gh api -X PUT repos/<owner>/<repo>/pages -f build_type=workflow`
   (repeat `cname` and `https_enforced=true`), then push the revert, which runs the restored
   workflow and deploys.
3. Re-verify domain, HTTPS and routes as in step 6 above. Leave `gh-pages` in place; it is
   inert while the source is the workflow.

Pages must be switched back **before or together with** the revert, never left pointing at a
branch whose content no longer matches the source on `main`.

## Known limitations

- On Windows the Ruby process intermittently crashes (`0xC0000005`). The build fails closed:
  that one code is retried once into a fresh `_site`; the crash is never accepted as success
  and any other failure aborts immediately.
- Publication depends on this one machine having the sibling theme checkout.
- The history of this repository already contains the pre-extraction shared files; the
  theme is private going forward.
