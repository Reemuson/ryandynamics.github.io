# Ryan Dynamics Website

Source repository for the Ryan Dynamics website.

**Live site:** https://www.ryandynamics.com.au

Ryan Dynamics provides electronics, embedded firmware, technical drafting, reverse engineering, and related services in Newcastle, NSW.

## Technical overview

The site is a static Jekyll website. It is built locally and the generated output is published to the `gh-pages` branch of GitHub Pages.

Key characteristics:

- Responsive HTML/CSS frontend
- Jekyll templating and content generation
- Minimal client-side JavaScript
- Responsive image generation and optimisation
- SEO metadata, sitemap, structured content, and canonical URLs
- Local Lighthouse performance auditing

## Local development

Prerequisites: Ruby 3.4 and Bundler, Node.js LTS, PowerShell 7, libvips, and the private
theme checked out as a sibling directory (`../Webdev_Ryan-Dynamics-Theme`).

```powershell
bundle install
npm install
pwsh scripts/site.ps1 preview
```

## Shared theme and publishing

Presentation comes from the private Ryan Dynamics Jekyll theme, pinned by commit in
`theme-pin.json`. The theme is never committed or vendored here. Production builds,
validation, publication and rollback are described in [docs/publishing.md](docs/publishing.md).
