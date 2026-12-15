# Play Store apps (TWA)

Bubblewrap projects for the two Play Store apps (P7-T11, ADR-029): `customer/` (GharCare) and
`partner/` (GharCare Partner). Only each folder's `twa-manifest.json` is committed; everything
Bubblewrap generates next to it — and above all the keystore (`*.keystore`) — stays out of git.

- Write or refresh the configs: `cd web && pnpm twa:manifest --host <domain>`
- Listing pictures: `cd web && pnpm store:assets --base https://<domain>` → `store/out/`
- Build, sign, upload, asset links: `docs/guides/08-play-store.md`
- Spec: `docs/specs/02-architecture.md` §5.1 · listing texts and form answers: `docs/store/play-listing.md`
