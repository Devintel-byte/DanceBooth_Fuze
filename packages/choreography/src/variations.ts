import type { RoutineManifest } from '@booth/contracts';

/** Number of different dances a routine offers (the default plus its variations). */
export function danceCount(routine: Pick<RoutineManifest, 'variations'>): number {
  return 1 + (routine.variations?.length ?? 0);
}

/**
 * The routine with dance `index` in place (0 = the default dance). Everything
 * else (song, timing, difficulty, id) is unchanged, so results and the
 * leaderboard still belong to the same routine.
 */
export function withDance(routine: RoutineManifest, index: number): RoutineManifest {
  const v = index > 0 ? routine.variations?.[index - 1] : undefined;
  if (!v || routine.animation.kind !== 'glb-timeline') return routine;
  return { ...routine, animation: { ...routine.animation, segments: v.segments }, moves: v.moves };
}

/** A random dance index, never the one played last time when there is a choice. */
export function pickDance(count: number, last: number | undefined, random: () => number = Math.random): number {
  if (count <= 1) return 0;
  if (last === undefined || last < 0 || last >= count) return Math.floor(random() * count);
  // Pick among the other count-1 dances.
  const i = Math.floor(random() * (count - 1));
  return i >= last ? i + 1 : i;
}

/** Moves this close to the cut are dropped: the judge needs this long after a move to score it. */
export const TRIM_JUDGE_MARGIN_SEC = 1;

/**
 * The dance cut to `maxSec` seconds (operator console "Dance length"): the
 * song ends there and only moves that can still be judged before the cut
 * remain, so scoring and the energy meter scale to the shorter dance.
 * 0, or a length at least as long as the song, keeps the whole dance.
 */
export function trimToLength(routine: RoutineManifest, maxSec: number): RoutineManifest {
  if (!(maxSec > 0) || maxSec >= routine.durationSec) return routine;
  const moves = routine.moves.filter((m) => m.timeSec <= maxSec - TRIM_JUDGE_MARGIN_SEC);
  // Never leave a dance without moves (an absurdly short setting): keep the first one.
  return { ...routine, durationSec: maxSec, moves: moves.length > 0 ? moves : routine.moves.slice(0, 1) };
}
