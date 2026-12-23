# OpenWorkfolio changelog

The public editor launched as v2.2.0. Related changes are grouped into patch
releases in the v2.2 series. The commit IDs below refer to the source history.

## [v2.2.10] — 2026-12-23

- Clarified local CV storage and optional cloud AI uploads in the English and Chinese terms.
- Added a choice after agreement. Private mode keeps edits in memory. Browser cache mode resumes the most recently saved CV in this browser and autosaves changes locally.

## [v2.2.9] — 2026-12-23

- Extended the transition from the terms dialog into the editor from 320 ms to 700 ms. Reduced motion still opens the editor immediately.
- Revised the Chinese terms, AI disclosure and decline screen for clarity.

## [v2.2.8] — 2026-12-23

- Agreeing to the terms now fades the dialog into the Lite editor. The editor opens immediately when reduced motion is enabled.

## [v2.2.7] — 2026-12-23

- Added English and Chinese Terms & Conditions before entering Lite. Acceptance lasts for the current visit. You can read the terms again from the workspace menu.

## [v2.2.6] — 2026-12-22

- Named the no-login editor OpenWorkfolio Lite. It starts in a private session and keeps optional saves on your device. The workspace menu links to Pro for account access.
- Fixed mixed Chinese and Latin PDF spacing and link hit areas. Long URLs stay editable when the address field scrolls.

## [v2.2.5] — 2026-12-20

- Restored the animated border while AI Polish is writing. With reduced motion enabled, the border stays colorful and still.
- Added the version next to the logo and adjusted the toolbar for narrow screens.
- Corrected the package, header and release index to follow the v2.2 series.

## [v2.2.4] — 2026-12-20

- Made résumé headings editable and independent of the workspace language.
- Added Noto Sans SC, Noto Serif SC and LXGW WenKai alongside IBM Plex Sans SC and TC. New CVs default to Noto Sans SC.
- Switched to the lowercase website address.

## [v2.2.3] — 2026-12-20

- Switched the hosted Polish and Tailor features to Gemma 4 26B and added checks for incomplete suggestions.
- Added self-hosting with guided setup for an optional AI provider and model. Credentials stay on the local server.
- Centered the README logo and added light and dark variants.

## [v2.2.2] — 2026-12-19

- Added an optional browser gallery with autosave, thumbnails, duplication and deletion. Each visit starts private.
- Added editable computer files with permission-based autosave, manual JSON downloads and checks for conflicting edits.

## [v2.2.1] — 2026-12-19

- Preserved Chinese when polishing selected Chinese résumé text.

## [v2.2.0] — 2026-12-19

- Launched the bilingual GitHub Pages editor with private in-memory editing, five templates, JSON backups, portrait photos and client-side Chinese font embedding.
- Added Content and Design tabs, draggable sections, rich text, per-field fonts, photo cropping, undo and redo, click-to-edit preview, zoom and a mobile Preview tab.
- Added a temporary Project Library, a Tailor drawer, a dark theme and optional reviewed AI edits through Cloudflare Workers AI.
- Supported searchable PDF, Word, SVG, EPS, PNG and print exports.
- Added GitHub Pages packaging, synthetic browser checks and offline tests.

## Release index

| Version | Date | Source commits | Change |
| --- | --- | --- | --- |
| [v2.2.5](https://github.com/yy1iang/openworkfolio/tree/v2.2.5) | 2026-12-20 | `5ae3b11`, `c2a0692`, `97ff241` | AI Polish border, version label and release numbering |
| [v2.2.4](https://github.com/yy1iang/openworkfolio/tree/v2.2.4) | 2026-12-20 | `bdb3230`, `b3fec8b` | Editable headings and Chinese typography |
| [v2.2.3](https://github.com/yy1iang/openworkfolio/tree/v2.2.3) | 2026-12-20 | `9fc2038`, `17697eb`, `8a9cb75` | Hosted AI, README branding and self-hosting |
| [v2.2.2](https://github.com/yy1iang/openworkfolio/tree/v2.2.2) | 2026-12-19 | `278438d` | Browser and local file storage |
| [v2.2.1](https://github.com/yy1iang/openworkfolio/tree/v2.2.1) | 2026-12-19 | `1c248a0` | Chinese polishing fix |
| [v2.2.0](https://github.com/yy1iang/openworkfolio/tree/v2.2.0) | 2026-12-19 | `5ec0be0` | Public editor launch |
