# Privacy

> **Change on 2026-12-14:** name entry, the leaderboard, the LAN score feed
> and the central registry were removed. Players are no longer asked for a
> name or player number, and the booth sends nothing over the network. Booths
> upgraded from an earlier version may still hold `players/` and `central/`
> folders in the data folder; they are no longer read and can be deleted.

Defaults (enforced in code, not just policy):

- **No recording.** Camera frames exist only in the participant renderer and the pose worker, as transient ImageBitmaps that are closed after inference. Video never crosses IPC, never touches disk, never leaves the PC.
- **No face recognition, no identity.** Pose landmarks only; players are "P1/P2" slots for the duration of one session.
- **No network.** No telemetry, analytics, uploads or update checks. The CSP forbids remote content.
- **No participant fields.** No names, emails, photos or QR sharing.

Stored locally (under the app's user-data folder):

| Data                                | Content                                                                                                                     | Retention                                                                    |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `records/sessions-YYYY-MM-DD.jsonl` | session counter, event profile id, routine, mode, difficulty, end reason, duration, input source, per-slot score and counts | `retention.sessionRecordDays` (default 30; 0 disables)                       |
| `logs/booth-*.log`                  | operational events and errors, no images or landmarks                                                                       | `retention.logDays` (default 14) and `retention.maxLogBytes` (default 50 MB) |
| `diagnostics/*.json`                | exported on operator request: versions, settings, metrics, recent log                                                       | Manual                                                                       |
| `settings.json`                     | booth configuration                                                                                                         | Until changed                                                                |

Participant UI state (selections, scores, calibration) is cleared on every reset.

Replay fixtures shipped with the app are synthetic. Any recorded landmark fixture must come from consenting testers, contain landmarks only, and document consent in its provenance.

A future photo/QR sharing feature is a separate consent and data-lifecycle project and must not be added implicitly.
