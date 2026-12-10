import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { canonicalBoneName, needsRigBake, retargetToRig, validateRig } from './glb';

/**
 * A Mixamo-style source skeleton (T-pose, bones along +Y of their parent)
 * and a Character Creator-style target (CC_Base_* names, A-pose arms, bone
 * axes rotated arbitrarily, different size). After retargeting, every limb
 * must point the same way in the world as on the source, frame by frame.
 */
type Spec = [name: string, parent: string | null, pos: [number, number, number]];

const MIXAMO: Spec[] = [
  ['mixamorigHips', null, [0, 100, 0]],
  ['mixamorigSpine', 'mixamorigHips', [0, 10, 0]],
  ['mixamorigSpine1', 'mixamorigSpine', [0, 10, 0]],
  ['mixamorigSpine2', 'mixamorigSpine1', [0, 10, 0]],
  ['mixamorigNeck', 'mixamorigSpine2', [0, 15, 0]],
  ['mixamorigHead', 'mixamorigNeck', [0, 10, 0]],
  ['mixamorigLeftShoulder', 'mixamorigSpine2', [5, 12, 0]],
  ['mixamorigLeftArm', 'mixamorigLeftShoulder', [12, 0, 0]],
  ['mixamorigLeftForeArm', 'mixamorigLeftArm', [27, 0, 0]],
  ['mixamorigLeftHand', 'mixamorigLeftForeArm', [25, 0, 0]],
  ['mixamorigRightShoulder', 'mixamorigSpine2', [-5, 12, 0]],
  ['mixamorigRightArm', 'mixamorigRightShoulder', [-12, 0, 0]],
  ['mixamorigRightForeArm', 'mixamorigRightArm', [-27, 0, 0]],
  ['mixamorigRightHand', 'mixamorigRightForeArm', [-25, 0, 0]],
  ['mixamorigLeftUpLeg', 'mixamorigHips', [9, -5, 0]],
  ['mixamorigLeftLeg', 'mixamorigLeftUpLeg', [0, -45, 0]],
  ['mixamorigLeftFoot', 'mixamorigLeftLeg', [0, -42, 0]],
  ['mixamorigLeftToeBase', 'mixamorigLeftFoot', [0, -8, 12]],
  ['mixamorigRightUpLeg', 'mixamorigHips', [-9, -5, 0]],
  ['mixamorigRightLeg', 'mixamorigRightUpLeg', [0, -45, 0]],
  ['mixamorigRightFoot', 'mixamorigRightLeg', [0, -42, 0]],
  ['mixamorigRightToeBase', 'mixamorigRightFoot', [0, -8, 12]],
];

const CC_OF: Record<string, string> = {
  Hips: 'CC_Base_Hip',
  Spine: 'CC_Base_Waist',
  Spine1: 'CC_Base_Spine01',
  Spine2: 'CC_Base_Spine02',
  Neck: 'CC_Base_NeckTwist01',
  Head: 'CC_Base_Head',
  LeftShoulder: 'CC_Base_L_Clavicle',
  LeftArm: 'CC_Base_L_Upperarm',
  LeftForeArm: 'CC_Base_L_Forearm',
  LeftHand: 'CC_Base_L_Hand',
  RightShoulder: 'CC_Base_R_Clavicle',
  RightArm: 'CC_Base_R_Upperarm',
  RightForeArm: 'CC_Base_R_Forearm',
  RightHand: 'CC_Base_R_Hand',
  LeftUpLeg: 'CC_Base_L_Thigh',
  LeftLeg: 'CC_Base_L_Calf',
  LeftFoot: 'CC_Base_L_Foot',
  LeftToeBase: 'CC_Base_L_ToeBase',
  RightUpLeg: 'CC_Base_R_Thigh',
  RightLeg: 'CC_Base_R_Calf',
  RightFoot: 'CC_Base_R_Foot',
  RightToeBase: 'CC_Base_R_ToeBase',
};

function build(
  specs: Spec[],
  rename: (n: string) => string,
  scale: number,
  axes: (n: string) => THREE.Quaternion,
): THREE.Object3D {
  const root = new THREE.Group();
  const byName = new Map<string, THREE.Bone>();
  // World positions first, then local transforms with arbitrary bone axes.
  const world = new Map<string, THREE.Vector3>();
  for (const [n, parent, p] of specs)
    world.set(
      n,
      new THREE.Vector3(...p)
        .multiplyScalar(scale)
        .add(parent ? world.get(parent)! : new THREE.Vector3()),
    );
  const worldQ = new Map<string, THREE.Quaternion>();
  for (const [n, parent] of specs) {
    const b = new THREE.Bone();
    b.name = rename(n);
    const wq = axes(n);
    worldQ.set(n, wq);
    const par = parent ? byName.get(parent)! : root;
    const pwq = parent ? worldQ.get(parent)! : new THREE.Quaternion();
    const pwp = parent ? world.get(parent)! : new THREE.Vector3();
    b.position.copy(world.get(n)!.clone().sub(pwp).applyQuaternion(pwq.clone().invert()));
    b.quaternion.copy(pwq.clone().invert().multiply(wq));
    par.add(b);
    byName.set(n, b);
  }
  root.updateMatrixWorld(true);
  return root;
}

const canon = (n: string) => n.replace('mixamorig', '');

/** Lower the arms of a T-posed skeleton by `deg` about the forward axis (an A-pose), keeping axes. */
function aPose(root: THREE.Object3D, deg: number) {
  root.traverse((o) => {
    const c = canonicalBoneName(o.name);
    if (c === 'LeftArm' || c === 'RightArm') {
      const side = c === 'LeftArm' ? -1 : 1;
      const parentQ = o.parent!.getWorldQuaternion(new THREE.Quaternion());
      const wq = o.getWorldQuaternion(new THREE.Quaternion());
      const rot = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 0, 1),
        (side * deg * Math.PI) / 180,
      );
      o.quaternion.copy(parentQ.invert().multiply(rot.multiply(wq)));
    }
  });
  root.updateMatrixWorld(true);
}

function dir(root: THREE.Object3D, from: string, to: string): THREE.Vector3 {
  let a: THREE.Object3D | null = null;
  let b: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (canonicalBoneName(o.name) === from) a = o;
    if (canonicalBoneName(o.name) === to) b = o;
  });
  const pa = new THREE.Vector3().setFromMatrixPosition(a!.matrixWorld);
  return new THREE.Vector3().setFromMatrixPosition(b!.matrixWorld).sub(pa).normalize();
}

describe('Character Creator retargeting', () => {
  it('maps CC_Base bones to the canonical skeleton', () => {
    expect(canonicalBoneName('CC_Base_L_Upperarm')).toBe('LeftArm');
    expect(canonicalBoneName('CC_Base_R_Calf')).toBe('RightLeg');
    expect(canonicalBoneName('CC_Base_Hip')).toBe('Hips');
    expect(canonicalBoneName('CC_Base_L_Mid2')).toBe('LeftHandMiddle2');
    // Twist bones have no Mixamo counterpart and keep their name.
    expect(canonicalBoneName('CC_Base_L_UpperarmTwist01')).toBe('CC_Base_L_UpperarmTwist01');
    const cc = build(
      MIXAMO,
      (n) => CC_OF[canon(n)]!,
      1,
      () => new THREE.Quaternion(),
    );
    expect(needsRigBake(cc)).toBe(true);
    const v = validateRig(cc);
    expect(v.missing).toEqual([]);
  });

  it('keeps every limb pointing the same way as the source, despite A-pose and different bone axes', () => {
    const source = build(
      MIXAMO,
      (n) => n,
      1,
      () => new THREE.Quaternion(),
    );
    // Target: CC names, 0.92 the size, and each bone's local axes twisted differently.
    let k = 0;
    const target = build(
      MIXAMO,
      (n) => CC_OF[canon(n)]!,
      0.92,
      () => new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3 * ++k, -0.7 * k, 0.45 * k)),
    );
    aPose(target, 40);

    // A clip on the source: left arm swings down and forward, forearm bends, hips bob.
    const t = [0, 0.5, 1];
    const armDown = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -1.2);
    const armFwd = new THREE.Quaternion()
      .setFromAxisAngle(new THREE.Vector3(0, 1, 0), -0.8)
      .multiply(armDown);
    const bend = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -1.0);
    const id = new THREE.Quaternion();
    const qs = (a: THREE.Quaternion[]) => a.flatMap((q) => q.toArray());
    const clip = new THREE.AnimationClip('wave', 1, [
      new THREE.QuaternionKeyframeTrack(
        'mixamorigLeftArm.quaternion',
        t,
        qs([id, armDown, armFwd]),
      ),
      new THREE.QuaternionKeyframeTrack('mixamorigLeftForeArm.quaternion', t, qs([id, bend, id])),
      new THREE.VectorKeyframeTrack('mixamorigHips.position', t, [0, 100, 0, 0, 90, 0, 0, 100, 0]),
    ]);
    const [baked] = retargetToRig(target, source, [clip]);
    expect(baked).toBeDefined();
    expect(baked!.tracks.some((tr) => tr.name === 'CC_Base_L_Upperarm.quaternion')).toBe(true);

    const sm = new THREE.AnimationMixer(source);
    sm.clipAction(clip).play();
    const tm = new THREE.AnimationMixer(target);
    tm.clipAction(baked!).play();
    sm.setTime(0.5);
    source.updateMatrixWorld(true);
    // Guard: the source clip really moves the arm (down, about 69 degrees).
    expect(
      dir(source, 'LeftArm', 'LeftForeArm').angleTo(new THREE.Vector3(1, 0, 0)),
    ).toBeGreaterThan(1);
    for (const time of [0, 0.25, 0.5, 0.75, 1]) {
      sm.setTime(time);
      tm.setTime(time);
      source.updateMatrixWorld(true);
      target.updateMatrixWorld(true);
      for (const [a, b] of [
        ['LeftArm', 'LeftForeArm'],
        ['LeftForeArm', 'LeftHand'],
        ['RightArm', 'RightForeArm'],
        ['LeftUpLeg', 'LeftLeg'],
        ['Spine2', 'Neck'],
      ] as const) {
        const angle = dir(source, a, b).angleTo(dir(target, a, b));
        expect(angle, `${a} at ${time}s`).toBeLessThan(0.02);
      }
    }
    // Hips drop by 10 % of the source hips height, scaled to the target (0.92).
    tm.setTime(0.5);
    target.updateMatrixWorld(true);
    let hips: THREE.Object3D | null = null;
    target.traverse((o) => {
      if (o.name === 'CC_Base_Hip') hips = o;
    });
    const y = new THREE.Vector3().setFromMatrixPosition(
      (hips as unknown as THREE.Object3D).matrixWorld,
    ).y;
    expect(y).toBeCloseTo(92 - 10 * 0.92, 0);
  });
});
