// Installs dancers exported from Reallusion Character Creator (CC4) into the booth.
//
// Put the exported FBX files in assets/characters/incoming/ (or pass another
// folder), one file per dancer, named after the dancer ("Adaeze.fbx"). Then:
//
//   pnpm assets:characters            (or: pnpm assets:characters "D:\CC exports")
//
// For each file it checks the skeleton (Character Creator CC_Base_* bones, or a
// Mixamo skeleton), that a skinned mesh and textures are inside, works out
// which way the dancer faces and how tall it is, copies it to
// assets/characters/<Name>.fbx and adds or updates its catalog.json entry.
// The installed dancers become the event's character list (in file-name
// order; pass --keep to add them to the current list instead).
//
// Afterwards render the character-select portraits: pnpm assets:portraits
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { characterCatalogSchema } from '@booth/contracts';
import {
  MIXAMO_BONE_MAP,
  canonicalBoneName,
  needsRigBake,
  parseModel,
  validateRig,
} from '../apps/desktop/src/renderer/participant/scene/glb';
import './node-model';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assets = path.join(root, 'assets');
const args = process.argv.slice(2);
const keep = args.includes('--keep');
const folder = path.resolve(
  args.find((a) => !a.startsWith('--')) ?? path.join(assets, 'characters', 'incoming'),
);
const catalogFile = path.join(assets, 'characters', 'catalog.json');
const profileFile = path.join(assets, 'profiles', 'fuze.json');

if (!existsSync(folder)) {
  mkdirSync(folder, { recursive: true });
  console.info(
    `Created ${folder}\nPut the Character Creator FBX exports there and run this again.`,
  );
  process.exit(0);
}
const files = readdirSync(folder)
  .filter((f) => /\.fbx$/i.test(f))
  .sort((a, b) => a.localeCompare(b));
if (!files.length) {
  console.info(`No .fbx files in ${folder}`);
  process.exit(1);
}

const catalog = JSON.parse(readFileSync(catalogFile, 'utf-8')) as {
  schemaVersion: 1;
  characters: Record<string, unknown>[];
};
const installed: string[] = [];
let failed = 0;

for (const file of files) {
  const stem = path.basename(file, path.extname(file));
  const displayName = stem.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const id = displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const target = `${displayName.replace(/\s+/g, '')}.fbx`;
  const src = path.join(folder, file);
  process.stdout.write(`${displayName}: `);
  const buf = readFileSync(src);
  let model;
  try {
    model = await parseModel(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
      file,
    );
  } catch (e) {
    console.info(`could not read the FBX (${(e as Error).message}). Export again as binary FBX.`);
    failed++;
    continue;
  }
  const scene = model.scene;
  scene.updateMatrixWorld(true);
  const cc = needsRigBake(scene);
  const rig = validateRig(scene);
  if (!rig.ok) {
    console.info(
      `skeleton not recognised (missing ${rig.missing.join(', ')}). Export with the Character Creator skeleton (CC_Base bones) or from Mixamo.`,
    );
    failed++;
    continue;
  }
  let skinned = 0;
  let textured = 0;
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    skinned++;
    for (const mat of ([] as THREE.Material[]).concat(m.material))
      if ((mat as THREE.MeshStandardMaterial).map) textured++;
  });
  if (!skinned) {
    console.info('no skinned mesh inside. Export the character with its mesh and skin.');
    failed++;
    continue;
  }
  // Facing: the left hip should sit on +X for a dancer facing +Z (the camera).
  const bone = (name: string) => {
    let hit: THREE.Object3D | null = null;
    scene.traverse((o) => {
      if (!hit && canonicalBoneName(o.name) === name) hit = o;
    });
    return hit as THREE.Object3D | null;
  };
  const wp = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  const lat = wp(bone('LeftUpLeg')!).sub(wp(bone('RightUpLeg')!));
  const yawDeg = Math.round((-Math.atan2(lat.z, lat.x) * 180) / Math.PI / 90) * 90 || 0;
  // Height from the skinned bounds; Character Creator works in centimetres.
  const size = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3());
  const raw = size.y > 20 ? size.y / 100 : size.y;
  const heightM = Math.min(2.0, Math.max(1.5, Math.round(raw * 100) / 100));

  copyFileSync(src, path.join(assets, 'characters', target));
  const entry = {
    id,
    displayName,
    kind: 'glb',
    file: `characters/${target}`,
    placeholder: false,
    license: {
      source: `${displayName} (Reallusion Character Creator 4), created for the FUZE Festival booth`,
      license:
        'Reallusion content licence: exported from Character Creator with export (Standard) licences for all content used; raw files must not be redistributed',
    },
    rig: {
      scale: 1,
      heightM,
      yawDeg,
      boneMap: MIXAMO_BONE_MAP,
      materialSlots: {},
      clips: { idle: 'happy-idle', celebrate: 'cheering' },
      clipFiles: ['animations/mixamo/happy-idle.fbx', 'animations/mixamo/cheering.fbx'],
    },
    palettes: [
      {
        id: 'original',
        name: 'Original outfit',
        primary: '#4D86FF',
        secondary: '#E6EEFF',
        accent: '#020820',
        skin: '#8D5524',
      },
    ],
  };
  const i = catalog.characters.findIndex((c) => c.id === id);
  if (i >= 0) {
    const old = catalog.characters[i]!;
    catalog.characters[i] = { ...entry, ...(old.thumbnail ? { thumbnail: old.thumbnail } : {}) };
  } else catalog.characters.push(entry);
  installed.push(id);
  console.info(
    `installed as ${target} (${cc ? 'Character Creator' : 'Mixamo'} skeleton, ${heightM} m, facing ${yawDeg ? `turned ${yawDeg}°` : 'the camera'}, ${skinned} meshes${textured ? '' : ', NO TEXTURES: export with "Embed Textures" on'})`,
  );
}

if (installed.length) {
  characterCatalogSchema.parse(catalog);
  writeFileSync(catalogFile, `${JSON.stringify(catalog, null, 2)}\n`);
  const profile = JSON.parse(readFileSync(profileFile, 'utf-8')) as { enabledCharacters: string[] };
  profile.enabledCharacters = keep
    ? [...new Set([...profile.enabledCharacters, ...installed])]
    : installed;
  writeFileSync(profileFile, `${JSON.stringify(profile, null, 2)}\n`);
  console.info(`\nCharacters on the booth: ${profile.enabledCharacters.join(', ')}`);
  console.info('Next: pnpm assets:portraits   (character-select pictures), then pnpm check');
}
if (failed) {
  console.info(`\n${failed} file(s) not installed; see the messages above.`);
  process.exit(1);
}
