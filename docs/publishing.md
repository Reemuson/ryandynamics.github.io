# Building and publishing the website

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

1. Commit your work and be on `main` with a clean tree.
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

## One-time GitHub configuration

Already live: custom domain `www.ryandynamics.com.au`, HTTPS enforced.

1. **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch
   `gh-pages`, folder `/ (root)`. Do this only once `gh-pages` has been pushed.
   The custom domain is kept by the `CNAME` file in the branch.
2. **Settings → Environments → github-pages → Deployment branches**: add `gh-pages`
   (it currently allows only `main`, which would block branch-based Pages deployments).
3. The old Actions workflow is removed by this change; merge it only after step 1.

Rollback of this configuration: switch the source back to GitHub Actions and restore
`.github/workflows/build.yaml` from `main` history (it needs the theme available to CI,
which this arrangement deliberately avoids).

## Known limitations

- On Windows the Ruby process intermittently crashes on exit (`0xC0000005`) after a
  completed build. The script accepts that one signature and relies on validation.
- Publication depends on this one machine having the sibling theme checkout.
- The history of this repository already contains the pre-extraction shared files; the
  theme is private going forward.
