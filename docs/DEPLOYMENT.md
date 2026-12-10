# Deploy with GitHub Pages

## Observed release status

Source release `df31e6f25b90285be5c1a156e5414dab7370c316` is verified on `main`. [Main validation](https://github.com/westkitty/recurring-bosses/actions/runs/48476876371) succeeded. [Pages run 48476876276](https://github.com/westkitty/recurring-bosses/actions/runs/48476876276) passed tests/build and uploaded [artifact 16369111249](https://github.com/westkitty/recurring-bosses/actions/runs/48476876276/artifacts/16369111249), then failed at `actions/configure-pages@v5`: the Pages site was **Not Found**. Deploy was skipped. The conventional URL is not a verified live release.

The available connection can publish Git content but has no supported Pages-site configuration mutation; the browser settings session was unauthenticated. The remaining repository action is to enable the publishing source below and rerun deployment. No new application build work is required to resolve this setting. After successful deployment, verify actual hosted gameplay and persistence. See [structured release evidence](evidence/phase7-publication.json).

## Enable the workflow source

1. Open **Settings → Pages** for the repository. Under **Build and deployment → Source**, select **GitHub Actions**. The repository must be eligible for Pages and have Actions enabled.
2. Check **Settings → Environments → github-pages**. GitHub can create it during the first deployment. If you manage environment protection rules, allow deployments from the configured default branch and satisfy any required approvals.
3. Push to the configured default branch, or open **Actions → Deploy GitHub Pages → Run workflow**, choose the default branch, and run it.

GitHub's trigger filter accepts branch pushes, then the build job compares the event ref with the repository's current configured default branch. Other branch pushes and manual runs selected on other branches skip build and deploy. Tag pushes do not trigger deployment. The independent validation workflow checks pushes and pull requests. The workflow file supplies the automation. The publishing source and environment settings are managed per repository.

## What gets published

The workflow installs the pinned lockfile with Node 24, runs the game tests, builds the Vite application and runs the Python repository checks. It adds `.nojekyll` and uploads `dist/`, whose root contains `index.html` and repository-relative bundled JavaScript/CSS assets. The development sources, save fixtures, test screenshots and local configuration are not copied into that artifact. Production source maps are included for debugging; they contain the game source, not credentials.

The upload occurs before `configure-pages`, so a missing Pages site does not discard the validated deployment artifact. A failed configure step still fails the job and prevents deployment; no successful publication is implied. Enable the repository's supported Pages source and rerun the workflow on the default branch to publish that build.

The game needs only a static host with WebGL2-capable clients. Champion generation, audio and saves run locally. `base: './'` supports the repository subpath. Release validation serves the production build beneath `/recurring-bosses/` rather than relying only on the dev server.

The standalone exporter additionally combines the compiled runtime and styles into one downloadable HTML file. It is a separate distributable, not a successful Pages deployment. Browser storage belongs to each origin; export/import is the supported way to move champion history between the hosted game and an offline file.

## Diagnose a failed or skipped run

- **Jobs skipped** — Confirm the event selected the repository's configured default branch and that the workflow exists there.
- **Configure Pages fails** — Confirm Pages is available and enabled and its source is **GitHub Actions**. Confirm repository policy permits the official Pages actions.
- **Deploy cannot get authorization** — Check the deploy job's `pages: write` and `id-token: write` permissions. Check environment branch rules and any pending approval. The repository-wide token default can stay read-only.
- **Deployment succeeds but the site or assets return 404** — Inspect the deployment URL, the artifact's root `index.html`, filename case, and asset paths at the repository subpath. Verify the action uploaded the intended output directory.

## Verify the live site

Open the successful run, match its commit to the intended release, and check both jobs. Follow the deployment URL displayed under the `github-pages` environment. Load the page and its CSS and JavaScript, exercise the checklist on the live site, and repeat the affected behavior at narrow and wide viewport widths. Record the commit, run link, live URL and results in [EVIDENCE.md](../EVIDENCE.md). Update the live URL in [PROJECT_STATE.md](../PROJECT_STATE.md).

[GitHub Pages publishing source documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
