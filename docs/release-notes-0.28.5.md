# v0.28.5

Release date: 2026-12-25

## Highlights

- **DSH 0.3.0 browser-owner verification compatibility (#150)**:
  - Inject `['connection', 'connection.authentication']` optionally inside `apply()` (no-op on DSH 0.2.2 hosts, cleared on disposal) so `connection.admit` no longer throws missing-inject errors (`503 owner-auth-unavailable`) on DSH 0.3.0 hosts.
  - Accept browser-owner Peers recognized in `deviceHub.lookup` in addition to the single legacy `browserPeer.id`, while continuing to refuse API Peers (`403`) and unauthenticated requests (`401`).
  - Covers `POST /plugins/dsh-prompt-templates/lessons/:id/verdict`, `/lessons/:id/graduation-holds`, and browser-authenticated `GET /lessons/summary`.
  - Read `admission.rejection` once before validating status code.

## Other Changes Since v0.28.4

- Opt-in per-session delivery score context and safe vocabulary gating (#146, #149).
- Opt-in system prompt preview budget details and lesson handover byte preservation (#147, #148).
- Preserve waits registered during a human turn in self-check (#144).
- Document `run_code` permission arguments (#143).

## Verification

- `pnpm verify` (pnpm 11.28.5): `typecheck`, `test:cli` (543/543), `build`, and `test:package` all passed.
