# OpenWorkfolio changelog

A substantial capability or design milestone advances the minor version and resets
the patch number. Refinements and fixes advance the patch number.

## [v2.5.2] — 2026-12-20

The logo menu now shows the OpenWorkfolio version on desktop and mobile.
The first label displayed the inherited CV Studio version, v2.1.5.
This release corrects the label and package version using the index below.

## Release index

The index maps changes to versions retroactively from the v2.1.5 baseline.
Publishing the same changes to GitHub Pages does not advance the version again.

| Version | Date | Commit | Change |
| --- | --- | --- | --- |
| `v2.5.2` | 2026-12-20 | `c2a0692` | Show the version next to the logo and adjust the toolbar for narrow screens. |
| `v2.5.1` | 2026-12-20 | `5ae3b11` | Restore the animated AI Polish border and respect reduced motion. |
| `v2.5.0` | 2026-12-20 | `b3fec8b` | Add Noto Sans SC, Noto Serif SC and LXGW WenKai, default to Noto Sans SC, and use the lowercase site address. |
| `v2.4.1` | 2026-12-20 | `bdb3230` | Keep editable résumé headings independent of the workspace language. |
| `v2.4.0` | 2026-12-20 | `8a9cb75` | Add local hosting with guided setup for an optional AI provider and model. |
| `v2.3.2` | 2026-12-19 | `17697eb` | Center the README logo and provide light and dark variants. |
| `v2.3.1` | 2026-12-19 | `9fc2038` | Use Gemma 4 26B for Polish and Tailor and reject incomplete suggestions. |
| `v2.3.0` | 2026-12-19 | `278438d` | Add optional browser autosave, a gallery and editable local files. Keep private sessions as the default. |
| `v2.2.1` | 2026-12-19 | `1c248a0` | Preserve Chinese when polishing Chinese résumé text. |
| `v2.2.0` | 2026-12-19 | `5ec0be0` | Launch the bilingual GitHub Pages editor with in-memory editing, local exports and optional Cloudflare Workers AI. |

## [v2.3.0] — 2026-12-19

- Added an optional browser gallery with autosave, thumbnails, duplication and deletion. Each visit starts private.
- Added editable computer files with permission-based autosave, manual JSON downloads and checks for conflicting edits.

## [v2.2.0] — 2026-12-19

- Adopted the split editor with Content and Design tabs, draggable sections, rich text, per-field fonts, photo cropping, undo and redo, click-to-edit preview and zoom.
- Added a temporary Project Library, a Tailor drawer for reviewed text, a mobile Preview tab, a dark theme and Word, SVG, EPS, PNG and print exports.

- Added the English and Chinese single-session résumé editor with five layouts, live preview, JSON backups, portrait photos and searchable PDF export.
- Added local Chinese font embedding, selectable Simplified and Traditional faces, and reset on navigation.
- Added optional reviewed AI edits through a separate Cloudflare Worker, with origin, size and rate limits.
- Added manual GitHub Pages packaging, synthetic browser checks and offline tests.
