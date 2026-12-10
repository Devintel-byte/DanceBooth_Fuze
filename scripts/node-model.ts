// Loads booth characters and animation clips in Node (for the asset scripts).
//
// three's loaders expect a browser: model files with textures ask for <img>
// elements and object URLs. Textures don't matter to these scripts (they
// read skeletons and motion), so a stub element that reports "loaded" lets
// the loaders finish without decoding any image.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type * as THREE from 'three';
import {
  needsRigBake,
  parseModel,
  retargetClips,
  retargetToRig,
  type LoadedModel,
} from '../apps/desktop/src/renderer/participant/scene/glb';

const g = globalThis as { document?: unknown; self?: unknown };
g.self ??= globalThis;
g.document ??= {
  createElementNS: () => ({
    style: {},
    setAttribute() {},
    removeEventListener() {},
    addEventListener(type: string, cb: (e: unknown) => void) {
      if (type === 'load') setTimeout(() => cb({}), 0);
    },
  }),
};

export const assetsDir = path.join(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  'assets',
);

/** Parses a model file under assets/ (GLB or FBX). */
export async function loadAssetModel(rel: string): Promise<LoadedModel> {
  const b = readFileSync(path.join(assetsDir, rel));
  return parseModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, rel);
}

/**
 * The character's own clips plus the clips in `clipFiles`, ready to play on
 * `root`: copied by bone name for Mixamo skeletons, baked onto Character
 * Creator and Biped (Rocketbox) skeletons, exactly as the booth does.
 */
export async function clipsFor(
  root: THREE.Object3D,
  own: THREE.AnimationClip[],
  clipFiles: readonly string[],
): Promise<THREE.AnimationClip[]> {
  const out = [...own];
  const bake = needsRigBake(root);
  for (const f of clipFiles) {
    const m = await loadAssetModel(f);
    out.push(...(bake ? retargetToRig(root, m.scene, m.animations) : m.animations));
  }
  return retargetClips(root, out);
}
