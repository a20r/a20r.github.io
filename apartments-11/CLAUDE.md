# Project conventions

## Repo model

- This repo hosts many small static projects. Each project is its own pull request, not its own repo.
- Pushes to `main` deploy the site root via `.github/workflows/deploy.yml`.
- Every PR gets a preview via `.github/workflows/preview.yml`, published to the `gh-pages` branch.

## Preview URLs

- No label: `https://a20r.github.io/previews/pr-<number>/`.
- Label `name=<name>` on the PR: `https://a20r.github.io/<name>/`.
  - The name must be lowercase letters, digits and hyphens.
  - If another open PR with a lower number uses the same name, or the name matches a top-level path of the site, the URL is `/<name>-<number>/`.
  - Adding, changing or removing the label moves the preview and deletes the old directory.
  - Closing the PR deletes its preview directories.
- When starting a new project PR, add the `name=<name>` label and read the preview URL from the bot comment on the PR.

## Preview workflow internals

- Each preview directory contains a `.preview-pr` file holding its PR number. Cleanup finds directories by that file, so do not remove it.
- All writes to `gh-pages` share one concurrency group (`gh-pages-write`) to avoid push races.
- The publish step removes `.git` from the workspace, so any later step that needs git must check out `gh-pages` separately.
- GitHub Pages can take a minute or two to serve a new commit, so a 404 right after a successful run is expected.
