<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/openworkfolio-dark.svg">
    <img src=".github/openworkfolio.svg" alt="OpenWorkfolio" width="360">
  </picture>
</h1>

[Open the résumé editor](https://yy1iang.github.io/OpenWorkfolio/)

A résumé editor for GitHub Pages with private sessions by default. English and 简体中文 controls, five templates, A4 and US Letter, editable sections, a photo, and searchable PDF export. No sign-in, server-side CV storage, analytics or app cookies. The app has no package dependencies.

## Preview locally

Run `npm start` from the project root with Python 3 installed, or use `python3 -m http.server 8145 --bind 127.0.0.1 --directory docs`. Visit <http://127.0.0.1:8145/>. JavaScript modules and fonts need HTTP. Opening index.html from disk will fail.

The editor opens with fictional sample data. **OpenWorkfolio → Start blank** creates a blank résumé. The language switch under **Workspace** translates the example until you edit it. Your own text stays as written. Workspace also holds the theme switch and privacy information.

- **Content** lets you drag sections into order, crop a portrait and format text with lists, links and custom fonts. Use Undo and Redo in the top bar for document changes.
- **Design** offers five templates, colors, paper sizes and fonts. The public version uses three standard Latin font families and bundled IBM Plex Sans SC and TC.
- Click a block on the live preview to jump to its field. Drag the divider to resize the panes. On a phone, switch between Content, Design and Preview.
- **Project Library** holds reusable project descriptions in memory while the page is open. Starting a blank résumé keeps this list. **OpenWorkfolio → Clear this tab** clears the current résumé, projects and undo history while keeping saved copies.
- **AI Polish** and **Tailor** work on one field at a time. Review the text before sending and accept or discard the suggestion. These controls explain how AI is disconnected until a Worker URL is configured.

## Choose where to save

Use the status button in the header or **OpenWorkfolio → Storage & CVs**. Every new visit and reload starts in **Private session** with a fictional example. Switching storage modes keeps the current draft. Use **Switch to private** to stop autosave and leave the saved copy intact.

- **Private session** keeps edits in this tab. Reloading or leaving discards the draft. **Ctrl/Cmd+S** downloads an editable JSON backup.
- **Save in this browser → Save here** opts the current CV into IndexedDB autosave. Open **Gallery** to reopen, duplicate, create or delete CVs. To save a separate variant, use **Save a copy** and edit its label. Browser copies are unencrypted. Other people with access to this browser profile and scripts served from the same origin can access them. Site data removal or browser eviction can erase them. Keep a separate backup.
- **Save on my computer → Save as…** writes an editable JSON file. **Open file** offers editing a private copy or granting permission to autosave to the selected file. File handles are forgotten when the page closes. In browsers without writable file pickers, use **Download JSON** and **Open file** instead. Download again after each editing session.

Check the save status before closing. **Ctrl/Cmd+S** saves pending changes immediately when linked, or downloads JSON when saving manually. If the saved copy changes elsewhere, save a new copy to preserve both versions. **Export → JSON backup** downloads the CV in every mode. **OpenWorkfolio → Open résumé JSON** imports a private copy. Backups contain the photo but exclude undo history and the separate project list. Keep them private.

**Delete all local data** removes OpenWorkfolio CVs from browser storage and clears the current tab after confirmation. Other open tabs can still contain in-memory drafts. Close those tabs and remove any exported files separately.

**Export** offers PDF, Word, SVG, EPS, PNG, JSON and print. Use PDF for searchable Chinese text with embedded fonts. EPS has limited Latin character support. SVG and PNG rendering can depend on fonts available on the device.

## Publish with GitHub Pages

The main branch holds the source. GitHub Pages serves the root of the gh-pages branch. A push to main alone leaves the live editor unchanged.

1. Run `node tests/app.test.mjs` and choose a fresh output directory outside the checkout.
2. Run `node scripts/configure.mjs /path/to/output` with the public Worker endpoint in the WORKER_URL environment variable. Omit the variable to turn off AI.
3. Copy the generated files including .nojekyll to a clean gh-pages checkout. Remove obsolete static files, review the diff, commit and push. In **Settings → Pages**, choose **Deploy from a branch**, **gh-pages**, **/ (root)**.
4. Check the live site with fictional text. Verify the preview, downloads, refresh and optional AI.

For an optional manual Actions deployment, copy scripts/pages.yml.example to .github/workflows/pages.yml using an account with workflow permissions, switch Pages to GitHub Actions and set WORKER_URL as a repository variable. Dispatch the workflow from main.

No GitHub token or Cloudflare account credential belongs in the public site. GitHub Pages has [usage restrictions](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) including restrictions on commercial SaaS.

## Optional AI on Workers Free

**AI Polish** and **Tailor** use [Gemma 4 26B](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) for every language, including English and Chinese. The selected field determines the language instructions. The model is fixed in the Worker and uses the native Workers AI binding without an external API key or paid fallback.

**Cost control.** Use an account on **Workers Free**, with a workers.dev subdomain already enabled. Verify the plan in the Cloudflare dashboard. The [shared free allocation](https://developers.cloudflare.com/workers-ai/platform/pricing/) is 10,000 Neurons per day at the time of packaging. On Free, exhausted quota means AI requests fail. Editing and downloads stay available. A paid plan can charge for overages. The setup flag below is your confirmation, not an automatic plan check. Do not set it on a paid account. Recheck pricing and model availability before deployment or changing plans.

### Provision the Worker from a trusted local terminal

Only run this when you intend to make the Worker public. Use Node 22 or later. The setup script uses Cloudflare's [Worker upload API](https://developers.cloudflare.com/workers/configuration/multipart-upload-metadata/) and [workers.dev subdomain API](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/subdomain/methods/create/). Scope the deployment token to the intended account with **Workers Scripts Edit** and **Workers AI Read** if needed for binding access. No deployment credentials are needed by site visitors or GitHub Actions.

Replace the lowercase owner and account ID. Use the exact HTTPS origin without a path or trailing slash, even when the site lives in a repository subdirectory. In Bash, the subshell discards these variables on exit.

```bash
(
  export SITE_ORIGIN=https://owner.github.io
  export CLOUDFLARE_ACCOUNT_ID=replace_with_account_id
  export WORKERS_FREE_CONFIRMED=yes
  read -rsp 'Cloudflare deployment token > ' CLOUDFLARE_API_TOKEN
  echo
  export CLOUDFLARE_API_TOKEN
  node worker/setup.mjs
)
```

The script installs **openworkfolio-ai** with AI, an allowed origin and a rate limiter. It turns off Worker observability and preview URLs. It stops if the name exists. For an intentional update of this same Worker, verify the account, source and existing bindings first, then set `UPDATE_OPENWORKFOLIO=yes` in the subshell. This replaces the script and bindings.

Use the returned public URL, shaped like `https://openworkfolio-ai.SUBDOMAIN.workers.dev/edit`, as WORKER_URL for the static build. That is the only runtime setting. The build script validates the endpoint and limits connections to its origin and the site itself. The workflow never uploads a Worker or handles a Cloudflare token.

The anonymous endpoint accepts JSON POST requests only at /edit. The Worker checks origin, limits body size, accepts only text, job and an optional polish or tailor action, and caps output. It uses Cloudflare's [rate limiter](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) for four calls per IP per minute per location. Origin checks apply to the whole GitHub Pages origin, and callers outside browsers can forge an Origin header. Rate limiting is approximate. These measures discourage casual abuse but cannot guarantee availability. To disable AI, disable the Worker endpoint, remove WORKER_URL and republish.

## Data handling

- Saving a CV does not send it to the host or Worker. Browser storage and file saves are opt-in. The site requests ordinary static files. Browsers may cache these assets, including the fixed font files, independently of résumé content. No service worker is installed. Browser extensions, autofill, OS clipboard and downloaded files are outside the app's control.
- The site never uploads your photo, entire résumé, or backup for AI. Review the two fields in the AI dialog. It masks common contact details, but it cannot identify every private detail. Remove sensitive information before sending. Only pressing **Send to Cloudflare** transmits the reviewed text and optional job description. The suggestion is editable and must be accepted. Check claims and replace masked placeholders.
- AI responses use no-store. No prompt or response logging, AI Gateway, database, KV or model training pipeline is configured. Normal platform metadata and operational exceptions still apply. See [GitHub Pages IP logging](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) and [Cloudflare data handling](https://developers.cloudflare.com/workers-ai/platform/data-usage/).
- Latin PDF text uses standard PDF fonts. Chinese text uses bundled IBM Plex Sans SC and TC regular and bold, subset in the browser. Each full font is about 5–8 MB before HTTP compression. Some uncommon characters and emoji may lack PDF glyphs. Check the output before sharing. The original fonts are from [IBM Plex](https://github.com/IBM/plex/tree/ba3013d72a8419a22c758cc51c44e04ac7ea565b) under the [SIL Open Font License](docs/fonts/LICENSE.txt).

## Verification

- `node --test tests/*.test.mjs` runs local model, privacy, Worker, provisioning and static packaging tests with synthetic inputs and mocked Cloudflare services.
- Run `geckodriver --port 4476` locally, then `node tests/browser.mjs` with Firefox and Poppler installed. The browser harness starts two loopback servers on random ports, exercises a nested Pages URL and the real Worker handler with fake inference, and checks Chinese PDF text and embedded fonts. It writes a synthetic PDF to the system temporary directory. Set SHOTS to an existing directory for preview screenshots.
- `node scripts/configure.mjs _site` creates a fresh static folder. Supply WORKER_URL only to prepare a connected build. The output folder must not exist. Serve that directory to preview the final artifact. A deployed Worker will reject localhost unless specifically configured for that origin.
