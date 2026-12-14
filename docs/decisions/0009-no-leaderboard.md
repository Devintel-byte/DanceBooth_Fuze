# 0009 — No leaderboard, no name entry; simpler dance moves

Date: 2026-12-14. Status: accepted. Supersedes the leaderboard, score-feed and
central-registry parts of 0007 (fair scoring) and 0008 (energy experience).

## Brief

The booth's use case does not need rankings. Players pick a character and
dance; nothing identifies them and nothing is ranked.

## Decisions

- **Removed everywhere:** the booth's leaderboard window and its operator
  panel; the "#N on today's board" and "View leaderboard" items on results;
  the LAN score feed to the event's main leaderboard (and its operator panel
  and status bar); the central registry (event-results/1) and its panel; the
  player registry (serial player ids) and the player list. Their IPC channels,
  preload role and Electron window are gone too.
- **No name entry.** `CHARACTER_SELECT` confirms straight into `CALIBRATION`.
  An operator start opens `CHARACTER_SELECT` (the player still picks a
  dancer). `NAME_ENTRY`, `CONFIRM_NAMES` and `session.nameEntryTimeoutSec` no
  longer exist; profiles that still set the timeout load without error (the
  key is ignored).
- **Session records stay** as an anonymous local log
  (`%APPDATA%\FUZE Power Stage\records`, retention in settings) for
  diagnostics. They carry no names or ids.
- **Old settings files** still holding `scoreFeed` or
  `displays.leaderboardDisplayId` load normally; those keys are dropped.
- **Home dancer** comes from the profile's `homeCharacter` (FUZE: Adaeze).
  The routine's reference character (`plan.json` `character`) is unchanged:
  clips are baked onto whichever character plays them.
- **Simpler moves.** The pool is Hip Hop Dancing (weight 3), Running Man,
  Kick Step and Gangnam Style. The seven less familiar clips (African
  Rainbow/Noodle, Samba, Hip Hop with Arms, Salsa, Robot, Tut) were removed.
  Hip Hop Dancing comes from a Sketchfab GLB, cleaned into a small clip with
  `scripts/import-glb-clip.mjs`. It is a seamless 8-beat loop, and its beat
  is set in `beatOverrides` because the measured beat fell just outside the
  whole-beat tolerance.
