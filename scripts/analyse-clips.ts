// Prints each dance clip's measured beat (see clip-beats.ts) on the plan's character.
// Usage: pnpm exec tsx scripts/analyse-clips.ts
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { characterCatalogSchema } from '@booth/contracts';
import { ClipPlayer, fitHipsToCharacter } from '../apps/desktop/src/renderer/participant/scene/glb';
import { measureClipBeat } from './clip-beats';
import { assetsDir, clipsFor, loadAssetModel } from './node-model';

const plan = JSON.parse(readFileSync(path.join(assetsDir, 'choreography/plan.json'), 'utf-8')) as {
  character: string;
  clipFiles: string[];
};
const catalog = characterCatalogSchema.parse(
  JSON.parse(readFileSync(path.join(assetsDir, 'characters/catalog.json'), 'utf-8')),
);
const character = catalog.characters.find((c) => c.id === plan.character);
if (!character?.file || !character.rig)
  throw new Error(`plan character "${plan.character}" not in the catalog`);
const model = await loadAssetModel(character.file);
const clips = await clipsFor(model.scene, model.animations, [
  ...new Set([...character.rig.clipFiles, ...plan.clipFiles]),
]);
const player = new ClipPlayer(
  model.scene,
  fitHipsToCharacter(model.scene, clips, character.rig.clips.idle),
);
for (const c of clips) {
  const b = measureClipBeat(player, model.scene, c.name);
  console.info(
    `${c.name.padEnd(22)} ${c.duration.toFixed(2)}s  beat ${b.beatSec.toFixed(3)}s (${(60 / b.beatSec).toFixed(1)} bpm)  downbeat ${b.downbeatSec.toFixed(2)}s  ${b.beats} beats  conf ${b.confidence}${b.loops ? '  loops' : ''}`,
  );
}
