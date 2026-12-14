# Branding, events and rebranding

Everything players see that is specific to a client or event comes from one
**event profile** (`assets/profiles/<id>.json`) plus files in `assets/`. The
shipped profile is `fuze` (FUZE Power Stage, placeholder branding until the official FUZE assets arrive). A new client or event is a new
profile; no code changes are needed.

## What a profile controls

| Field                         | What it does                                                                                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                          | Profile id (lowercase, dashes). Also the **event id** stored with each session in the local session log                                            |
| `productName`                 | App name in the header, operator console title and window titles (max 40 characters)                                                               |
| `productNameAccent`           | Optional part of `productName` drawn in the brand orange, e.g. `"FUZE"` in `"FUZE Power Stage"`                                                    |
| `eventName`                   | Shown in the operator console and used in the logo's alt text                                                                                      |
| `tagline`                     | Line under "Feel the beat." on the attract screen                                                                                                  |
| `logo`                        | Optional logo file, e.g. `"branding/fuze.png"` (FUZE has none yet). Shown top-right on the participant screens                                     |
| `colors`                      | The 13 theme colours (see below)                                                                                                                   |
| `fonts.display`, `fonts.body` | Font family plus a local font file (`file`, e.g. a variable `.woff2`) or one file per weight (`faces: [{ file, weight }]`, `.otf`/`.ttf`/`.woff2`) |
| `stageTheme`                  | `dance-studio`, `neon-club` or `fuze-stage` (the festival stage that powers up)                                                                    |
| `experience`                  | `dance-off` (points per move, default) or `energy` (players fill a shared energy meter; see [decision 0008](decisions/0008-energy-experience.md))  |
| `energy.fullChargeShare`      | Energy only: share of a song's moves that, all matched, fill the meter (default `0.75`; higher = harder)                                           |
| `energy.meterLabel`           | Energy only: meter heading, e.g. `"FUZE energy"`                                                                                                   |
| `enabledRoutines`             | Songs offered at this event (the first plays behind the attract screen)                                                                            |
| `enabledCharacters`           | Characters offered at this event, in display order                                                                                                 |
| `homeCharacter`               | Optional: the character dancing on the start and mode screens (must be in `enabledCharacters`). FUZE: `adaeze`                                     |
| `defaultDifficulty`, `modes`  | `easy`/`normal`/`hard`; `single` and/or `duo`                                                                                                      |
| `session`                     | Timeouts (attract, selection, calibration, tutorial, countdown, results, tracking loss)                                                            |
| `results.tiers`               | Result titles and messages by score                                                                                                                |

## Quick changes from the operator console

For one event or a quick rebrand you do not need to edit the profile: the
operator console's **Event settings** panel changes the app name (and its
highlighted word), event name, start-screen line, meter label, the primary,
accent and stage colours, the logo, the dance length and the results-screen
time. They are saved in the booth's settings (`customization`, per event id)
and laid over the profile when the screens load; the profile file is not
changed, so **Reset to defaults** always returns to it. Readable shades are
derived automatically (a darker primary for white button text, a dark enough
stage background), and the panel warns when a colour is hard to read.
Uploaded logos are copied to the booth's data folder (`custom/`) and served as
`_custom/logo-….png`; the installed app's name, installer and data folder do
not change (see below).

## Switching the active event

Operator console → **Maintenance** → **Event profile**, then **Reload participant
screen**. The choice is saved. New installs (and settings left on a retired
profile: the dev showcase or Maltina) start on `fuze`.

## Making a new brand profile

1. Copy `assets/profiles/fuze.json` to `assets/profiles/<new-id>.json` and change `id`.
2. Set `productName`, `productNameAccent` (or remove it), `eventName`, `tagline`.
3. **Logo:** put the approved file in `assets/branding/` (PNG with a transparent
   background is best; SVG also works) and set `logo`. Never redraw, recolour or
   imitate a client's logo; ask for the official file. The app shows it unaltered,
   on a plain white card, never stretched or used as a watermark. If the logo file has
   a large transparent margin, trim it in an image editor.
4. **Colours:** fill in `colors` (hex `#RRGGBB`):

   | Token                                       | Used for                                                                            |
   | ------------------------------------------- | ----------------------------------------------------------------------------------- |
   | `brandOrange`                               | Main brand colour: borders, selected cards, Player 1, the name accent, dancer icons |
   | `brandOrangeDark`                           | Primary buttons (white text on it). Must be dark enough for white text              |
   | `brandGold`, `brandGoldLight`               | Second brand colour: Player 2, check marks, highlights                              |
   | `surfacePage`, `surfaceCard`, `surfaceWarm` | Light panels and cards                                                              |
   | `textPrimary`, `textSecondary`              | Text on light panels                                                                |
   | `borderSubtle`                              | Card borders                                                                        |
   | `stageBackground`, `stagePanel`             | Dark gameplay background and the name pill                                          |
   | `textOnDark`                                | Text on dark backgrounds and buttons                                                |

   `pnpm test` checks every profile for readable contrast (WCAG 2.1: 4.5:1 for text,
   3:1 for large numerals). A brand colour that is too light for white text needs a darker shade for `brandOrangeDark`; keep the exact
   brand colour in `brandOrange`.

5. **Fonts:** put the font files in `assets/fonts/<family>/` with their licence, and
   set `fonts` (see `assets/profiles/fuze.json`: BentonSans, one file per weight).
   File names may not contain spaces. The app works offline, so the file must be local (Google Fonts are
   available as `.woff2` from the font's repository or the Fontsource npm packages).
   Letters the font lacks fall back to Segoe UI.
6. Choose `enabledRoutines` and `enabledCharacters`.
7. Run `pnpm check`, then `pnpm dev`, switch to the profile and look at every screen
   (attract, mode, character, calibration, playing, results).
8. Record the logo, font and colours in `docs/asset-licenses.md`.

## Characters

Characters live in `assets/characters/catalog.json`. Any skeleton the app knows
plays every dance: Mixamo (`mixamorig*` bones), Reallusion Character Creator
(`CC_Base_*`) and 3ds Max Biped (`Bip01_*`, e.g. Microsoft Rocketbox). Mixamo
skeletons take the clips directly; the other two get the clips retargeted onto
their own bone axes and rest pose when they load.

1. Put the model (GLB or FBX) in `assets/characters/`. For Character Creator
   exports, `pnpm assets:characters` does steps 1, 2 and 4 for you (see
   [character-creator-dancers.md](character-creator-dancers.md)).
2. Copy an existing catalog entry (e.g. `tunde`) and change `id`, `displayName`,
   `file`, `license` and `rig.heightM` (the app scales the model to that height
   whatever units the file uses).
3. Render its portrait for the character-select card:

   ```bash
   pnpm assets:portraits -- --only <id>
   ```

   The portrait at `characters/thumbs/<id>.png` is picked up automatically.

4. Add the id to the profile's `enabledCharacters`.

`pnpm assets:prune` deletes any model or portrait the catalog no longer uses
(and any unused clip, song or routine).

### Character line-up (2026-12-10)

Adaeze, Tunde, Zainab and Emeka: Microsoft Rocketbox avatars (MIT licence),
converted to light GLB files (1.5 to 3 MB each). They replace the Mixamo cast.

## Songs

See [custom-music.md](custom-music.md).

## Application name, installer and data folder

The visible name comes from the profile. The installed application itself is named
**FUZE Power Stage** in `apps/desktop/package.json` (`productName`) and
`apps/desktop/forge.config.ts` (`name`, `executableName`, Squirrel `name` and
`setupExe`). Change these only when the product itself is renamed, because:

- the data folder (`%APPDATA%\<productName>`: settings, session records,
  logs) follows `productName`. The app copies data from the previous folder name
  once on first start (`user-data-migration.ts`); update the old name there if you
  rename again;
- the Squirrel `name` identifies the installed app. A new name installs side by side
  with the old one, so uninstall the old one.

`pnpm make:win` then produces `<setupExe>` (see [release-checklist.md](release-checklist.md)).
