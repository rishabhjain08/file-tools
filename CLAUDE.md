# Project rules: File Tools

File Tools is a privacy-hardened fork of BentoPDF, published at
https://rishabhjain08.github.io/file-tools/. Files must never leave the
visitor's device. `PRIVACY-HARDENING.md` explains how that is enforced.

## Anything that leaves the device must be announced

The site contacts nothing outside itself, except what `site/security/policy.mjs`
allows. Today that is only the timestamp relay, used by Timestamp PDF. Any
feature that sends anything over the internet, now or in future, must:

1. **Show a clear notice on its own page before anything is sent.** The
   notice says what is sent, through which service, to whom, and what they can
   see (for example the IP address and time), in plain words. Add a short
   reminder next to the button that sends it.
2. **Be named on every page that concerns it.** That includes related tools
   (for example Digital Signature for timestamping), the workflow builder if
   it has a step for it, the FAQ ("Does any tool send anything over the
   internet?") and the privacy page.
3. **Have an audit test that fails if a notice goes missing.** See
   `site/tests/audit/relay.spec.mjs`.
4. **Be let through the network lock only on the pages that need it.** Every
   page sends Chrome's `Connection-Allowlist` (via the service worker), which
   lists only this site and the exact outside links the pages show. Add an
   outside address for a feature to `RELAY_PAGES` / the lock in
   `site/security/policy.mjs` and `site/security/link-targets.mjs`, for its
   pages only, and extend `site/tests/audit/network-lock.spec.mjs`.
   Like the timestamp relay, it must be **off until the visitor switches it
   on** in the site-wide setting at the top of every page (`guard.js`,
   `sw.js`); while off, nothing may be sent. Every such feature goes under
   that one setting, which visitors see as **Online features**: never add a
   second switch, and list the new feature in the setting's confirmation and
   in the "Online features" section of the privacy page.
5. **Be documented in `PRIVACY-HARDENING.md`:** what is sent, why, and the risks.

A feature that cannot meet these stays switched off (`DISABLED_TOOLS` in
`site/security/policy.mjs`).

## Plain words for visitors

Visitors are not technical. Everything the site itself writes for them
(notices, buttons, the top bar, confirmations, the privacy page, the FAQ,
reasons a tool is switched off) uses everyday words:

- Say what happens and who sees what, not how it is built. Write "forwarding
  service", "timestamp company", "fingerprint (a short code worked out from
  the file)", "Online features"; not "relay", "TSA", "RFC 3161", "hash",
  "service worker", "CSP" or "Connection-Allowlist".
- A technical name may appear only after the plain explanation, in brackets
  or as an address in `<code>`, when a visitor needs it to recognise
  something (for example a name BentoPDF's own page uses).
- Keep the technical names in code, comments, tests and
  `PRIVACY-HARDENING.md`, which are for developers.
- `site/tests/audit/relay.spec.mjs` ("plain words") fails if the online
  features texts use these terms; extend its list when adding a feature.

## When asking the owner to do something

Give a **direct link** to every page they need to open (GitHub settings,
Cloudflare dashboard, and so on), not directions like "go to Settings, then
Pages". Add a short line saying what to click once there. Use links wherever
one exists.

## Public repository

The repository is public. Never commit personal details: no names, email
addresses or usernames derived from them, local paths, or file metadata in
fixtures. If an address or setting would reveal one (for example a
`workers.dev` subdomain), ask the owner first.

## Changes and deploys

- Work on a branch and open a pull request against `main`. The site deploys
  only from `main`, after the "Build and privacy audit" job passes. After each
  deploy, the "Live site check" and "Timestamp relay check" jobs check the
  published site and the relay.
- GitHub Pages must deploy from **GitHub Actions**, never from a branch: a
  branch deploy publishes the raw source and skips the audit.
- The timestamp relay (`site/relay/`) is deployed by Cloudflare's GitHub
  integration when it changes on `main`. No token is involved.
- Keep edits to BentoPDF's own files minimal, and list each one in
  `PRIVACY-HARDENING.md`, so upstream updates stay easy.
