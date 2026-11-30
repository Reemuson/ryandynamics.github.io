#requires -Version 7
<#
.SYNOPSIS
  Local build and publication workflow for www.ryandynamics.com.au.

.DESCRIPTION
  preview   Serve the site for development (no checks).
  build     Verify theme pin and clean source, then build production into _site.
  validate  Validate _site (no private source, source maps, dev files, broken links).
  publish   build + validate, then commit _site to the gh-pages worktree.
            Nothing is pushed unless -Push is given.
  rollback  Restore an earlier gh-pages state as a new commit (-To <sha>).
            Nothing is pushed unless -Push is given.

  The private theme is the sibling checkout ../Webdev_Ryan-Dynamics-Theme, pinned by
  commit in theme-pin.json. Only generated static output is ever published.

.PARAMETER Rehearse
  Allow publishing from a branch other than main (for rehearsals only).
#>
[CmdletBinding()]
param(
	[Parameter(Mandatory, Position = 0)]
	[ValidateSet('preview', 'build', 'validate', 'publish', 'rollback')]
	[string]$Command,
	[switch]$Push,
	[switch]$Rehearse,
	[string]$To
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Parent = Split-Path $Root -Parent
$ThemeDir = Join-Path $Parent 'Webdev_Ryan-Dynamics-Theme'
$PagesDir = Join-Path $Parent 'Webdev_Ryan-Dynamics-Pages'
$Site = Join-Path $Root '_site'
$Branch = 'gh-pages'
$Domain = 'www.ryandynamics.com.au'

function Invoke-Git {
	param([string]$Dir, [string[]]$GitArgs, [switch]$Raw)
	# Published output must be committed byte-for-byte as validated, so the Pages worktree
	# never converts line endings. Source and theme repositories use the normal settings.
	$exact = if ($Dir -eq $PagesDir) { @('-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false') } else { @() }
	$output = & git -C $Dir @exact @GitArgs 2>&1
	if ($LASTEXITCODE -ne 0) { throw "git $($GitArgs -join ' ') failed in ${Dir}: $output" }
	if ($Raw) { return $output }
	return ($output | ForEach-Object { "$_" }) -join "`n"
}

function Assert-ThemePin {
	$pin = Get-Content (Join-Path $Root 'theme-pin.json') -Raw | ConvertFrom-Json
	if (-not (Test-Path (Join-Path $ThemeDir '.git'))) { throw "Theme checkout not found at $ThemeDir" }
	$dirty = Invoke-Git $ThemeDir @('status', '--porcelain')
	if ($dirty) { throw "Theme checkout has uncommitted changes:`n$dirty" }
	$head = Invoke-Git $ThemeDir @('rev-parse', 'HEAD')
	if ($head -ne $pin.commit) { throw "Theme HEAD $head does not match pinned commit $($pin.commit). Check out the pinned commit, or update theme-pin.json deliberately." }
	$spec = Get-Content (Join-Path $ThemeDir 'ryandynamics-jekyll-theme.gemspec') -Raw
	if ($spec -notmatch 'spec\.version\s*=\s*"([^"]+)"' -or $Matches[1] -ne $pin.version) { throw "Theme gemspec version does not match pinned $($pin.version)" }
	if ((Get-Content (Join-Path $Root 'Gemfile') -Raw) -notmatch [regex]::Escape("`"= $($pin.version)`"")) { throw "Gemfile does not require theme = $($pin.version)" }
	$tag = & git -C $ThemeDir rev-parse -q --verify "refs/tags/v$($pin.version)^{commit}" 2>$null
	$tagged = ($LASTEXITCODE -eq 0)
	if ($tagged -and $tag -ne $pin.commit) { throw "Tag v$($pin.version) points to $tag, not the pinned commit" }
	Write-Host "Theme $($pin.version) pinned at $($head.Substring(0, 7))$(if ($tagged) { ' (tagged)' } else { ' (untagged release candidate)' })"
	return $pin
}

function Assert-Source {
	$dirty = Invoke-Git $Root @('status', '--porcelain')
	if ($dirty) { throw "Source tree has uncommitted changes; commit or stash them first:`n$dirty" }
	$branch = Invoke-Git $Root @('rev-parse', '--abbrev-ref', 'HEAD')
	if ($branch -ne 'main' -and -not $Rehearse) { throw "Publish from main (currently on '$branch'). Use -Rehearse only for rehearsals." }
	$sha = Invoke-Git $Root @('rev-parse', 'HEAD')
	Write-Host "Source $branch at $($sha.Substring(0, 7)) is clean"
	return $sha
}

function Build-Site {
	$env:BUNDLE_FROZEN = 'true'
	$env:JEKYLL_ENV = 'production'
	# Any abnormal termination fails the build. The only allowance is ONE retry, into a
	# fresh output directory, after the intermittent Windows access violation (0xC0000005)
	# in Ruby's native extensions. The crash itself is never treated as success.
	$crash = -1073741819
	for ($attempt = 1; $attempt -le 2; $attempt++) {
		if (Test-Path $Site) { Remove-Item $Site -Recurse -Force }
		Push-Location $Root
		try {
			& bundle exec jekyll build --config '_config.yaml,_config.production.yml' --destination _site 2>&1 |
				Where-Object { "$_" -notmatch 'Generating new image|VIPS-WARNING|^\s*$' } |
				ForEach-Object { "$_" }
			$code = $LASTEXITCODE
		}
		finally { Pop-Location }
		if ($code -eq 0) { return }
		if ($code -eq $crash -and $attempt -lt 2) {
			Write-Warning 'Jekyll crashed (0xC0000005); retrying once with a fresh output directory.'
			continue
		}
		throw "Jekyll build failed (exit $code, attempt $attempt)"
	}
}

function Test-Site {
	if (-not (Test-Path $Site)) { throw 'No _site directory; run build first.' }
	& node (Join-Path $PSScriptRoot 'validate-output.mjs') $Site
	if ($LASTEXITCODE -ne 0) { throw 'Output validation failed' }
}

function Initialize-PagesWorktree {
	if (Test-Path (Join-Path $PagesDir '.git')) { return }
	$local = & git -C $Root rev-parse -q --verify "refs/heads/$Branch" 2>$null
	if ($LASTEXITCODE -eq 0) {
		Invoke-Git $Root @('worktree', 'add', $PagesDir, $Branch) | Out-Null
		return
	}
	$remote = & git -C $Root rev-parse -q --verify "refs/remotes/origin/$Branch" 2>$null
	if ($LASTEXITCODE -eq 0) {
		Invoke-Git $Root @('worktree', 'add', '-b', $Branch, $PagesDir, "origin/$Branch") | Out-Null
		return
	}
	# First publication: an orphan branch holding only generated output.
	Invoke-Git $Root @('worktree', 'add', '--detach', $PagesDir) | Out-Null
	Invoke-Git $PagesDir @('checkout', '--orphan', $Branch) | Out-Null
	Invoke-Git $PagesDir @('rm', '-rf', '--quiet', '.') | Out-Null
}

function Clear-Worktree {
	Get-ChildItem $PagesDir -Force | Where-Object { $_.Name -ne '.git' } | Remove-Item -Recurse -Force
}

function Publish-Branch {
	if ($Push) {
		Invoke-Git $PagesDir @('push', '-u', 'origin', $Branch) | Write-Host
	}
	else {
		Write-Host "Not pushed. To publish: git -C `"$PagesDir`" push -u origin $Branch"
	}
}

switch ($Command) {
	'preview' {
		Push-Location $Root
		try { & bundle exec jekyll serve --livereload }
		finally { Pop-Location }
	}
	'build' {
		Assert-ThemePin | Out-Null
		Assert-Source | Out-Null
		Build-Site
		Test-Site
	}
	'validate' { Test-Site }
	'publish' {
		$pin = Assert-ThemePin
		$source = Assert-Source
		Build-Site
		Test-Site
		Initialize-PagesWorktree
		Clear-Worktree
		Get-ChildItem $Site -Force | Copy-Item -Destination $PagesDir -Recurse -Force
		New-Item -ItemType File -Path (Join-Path $PagesDir '.nojekyll') -Force | Out-Null
		if ((Get-Content (Join-Path $PagesDir 'CNAME') -Raw).Trim() -ne $Domain) { throw 'CNAME mismatch in output' }
		Invoke-Git $PagesDir @('add', '-A') | Out-Null
		if (-not (Invoke-Git $PagesDir @('status', '--porcelain'))) { Write-Host 'Output identical to the last publication; nothing to commit.'; return }
		$message = "Publish $($source.Substring(0, 7)) with theme $($pin.version) ($($pin.commit.Substring(0, 7)))`n`nSource: $source`nTheme: $($pin.commit)`nBuilt: $((Get-Date).ToUniversalTime().ToString('s'))Z"
		Invoke-Git $PagesDir @('commit', '-q', '-m', $message) | Out-Null
		Write-Host "Committed $(Invoke-Git $PagesDir @('rev-parse', '--short', 'HEAD')) to $Branch"
		Publish-Branch
	}
	'rollback' {
		if (-not $To) { throw 'Specify the gh-pages commit to restore: -To <sha>' }
		Initialize-PagesWorktree
		$target = Invoke-Git $PagesDir @('rev-parse', '--verify', "$To^{commit}")
		$history = (Invoke-Git $PagesDir @('rev-list', $Branch)) -split "`n"
		if ($history -notcontains $target) { throw "$To is not in the $Branch history" }
		Clear-Worktree
		Invoke-Git $PagesDir @('checkout', $target, '--', '.') | Out-Null
		Invoke-Git $PagesDir @('add', '-A') | Out-Null
		if (-not (Invoke-Git $PagesDir @('status', '--porcelain'))) { Write-Host 'Already at that state.'; return }
		Invoke-Git $PagesDir @('commit', '-q', '-m', "Roll back to $($target.Substring(0, 7))`n`nRestores the published tree of $target as a new commit.") | Out-Null
		Write-Host "Rollback committed as $(Invoke-Git $PagesDir @('rev-parse', '--short', 'HEAD'))"
		Publish-Branch
	}
}
