/**
 * Pure spatial audio helpers for ProxiSpeak.
 * Calculates whether a line-of-sight segment between two avatars
 * crosses an audio-blocking obstacle (Liang-Barsky clipping).
 */

export function doesSegmentIntersectRect(x1, y1, x2, y2, rect) {
  if (
    !rect ||
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0
  ) {
    return false;
  }

  const dx = x2 - x1;
  const dy = y2 - y1;

  const p = [-dx, dx, -dy, dy];
  const q = [
    x1 - rect.x,
    rect.x + rect.width - x1,
    y1 - rect.y,
    rect.y + rect.height - y1,
  ];

  let t0 = 0;
  let t1 = 1;

  for (let i = 0; i < 4; i += 1) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }

  return t0 <= t1;
}

export function isAudioBlockedByObstacles(fromPos, toPos, obstacles = []) {
  if (!fromPos || !toPos || !Array.isArray(obstacles) || obstacles.length === 0) {
    return false;
  }

  return obstacles.some(
    (obstacle) =>
      obstacle?.blocksAudio !== false &&
      doesSegmentIntersectRect(
        fromPos.x,
        fromPos.y,
        toPos.x,
        toPos.y,
        obstacle
      )
  );
}

export function computeSpatialGain(
  distance,
  { audioRange = 100, fullVolumeRange = 20, blocked = false, blockedFactor = 0.25 } = {}
) {
  const base = Math.max(
    0,
    Math.min(1, (audioRange - distance) / (audioRange - fullVolumeRange))
  );

  return blocked ? base * blockedFactor : base;
}
