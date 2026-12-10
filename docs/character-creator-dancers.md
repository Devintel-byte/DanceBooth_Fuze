# New dancers from Character Creator 4

The FUZE booth takes dancers straight from Reallusion Character Creator 4
(CC4). No Mixamo upload is needed: the booth recognises the CC skeleton
(`CC_Base_*` bones) and retargets every dance onto it, correcting for CC's
A-pose and bone axes.

Optional upgrade: the booth currently uses four Rocketbox dancers (Adaeze,
Tunde, Zainab, Emeka). Character Creator lets you build your own cast with
festival outfits; installing them replaces that list.

## 1. Build the dancers in CC4

- Start each dancer from a CC4 base character with an African skin and head
  morph. Give them festival outfits; FUZE blue and white suit the stage.
- Use only CC's built-in content, or store content you hold an export
  (Standard) licence for. CC will not export store content without that
  licence. The booth swaps whole finished models, which the licence allows.
- Leave each dancer in the default A-pose. Don't add a motion; the booth
  brings its own dances.
- Keep hair and clothing at normal (game) detail. The booth runs up to two
  dancers at once.

## 2. Export each dancer

In CC4, open **File > Export > FBX > Clothed Character**, then set:

| Setting                   | Value                                     |
| ------------------------- | ----------------------------------------- |
| Target Tool Preset        | **Unity 3D** (Blender also works)         |
| FBX Options               | Mesh only: no motion, no facial animation |
| Embed Textures            | **On**                                    |
| Delete Hidden Faces       | On                                        |
| Texture size (if offered) | 2048                                      |

Save the file under the dancer's name, for example `Adaeze.fbx`,
`Zainab.fbx`, `Tunde.fbx` and `Emeka.fbx`. The file name is the name shown
on the booth.

## 3. Install them in the booth

1. Copy the four FBX files to `E:\dancebooth_Fuze\assets\characters\incoming\`.
2. In a terminal in `E:\dancebooth_Fuze`, run:

   ```
   pnpm assets:characters
   pnpm assets:portraits
   pnpm check
   pnpm dev
   ```

`assets:characters` checks each file (skeleton, mesh, textures), works out
the dancer's height and which way it faces, copies it next to the other
characters and makes the four new dancers the booth's character list.
`assets:portraits` renders the character-select pictures.

To add dancers to the current list instead of replacing it, use
`pnpm assets:characters --keep`.

## If a file is refused

- "skeleton not recognised": export again with the Unity 3D or Blender
  preset. Both keep the `CC_Base_*` bone names the booth looks for.
- "NO TEXTURES": export again with Embed Textures on.
- "could not read the FBX": export as binary FBX, not ASCII.

The dance moves the players are scored on don't change with the dancer,
so no routines need rebuilding.
