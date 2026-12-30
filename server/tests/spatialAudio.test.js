import test from "node:test";
import assert from "node:assert/strict";
import {
  doesSegmentIntersectRect,
  isAudioBlockedByObstacles,
  computeSpatialGain,
} from "../../client/src/spatialAudio.js";

test("detects line segment intersecting an obstacle rectangle", () => {
  const wall = { x: 100, y: 0, width: 20, height: 200, blocksAudio: true };
  assert.equal(doesSegmentIntersectRect(50, 100, 150, 100, wall), true);
  assert.equal(doesSegmentIntersectRect(50, 250, 150, 250, wall), false);
  assert.equal(doesSegmentIntersectRect(0, 0, 99, 0, wall), false);
});

test("respects blocksAudio flag on obstacles", () => {
  const wall = { x: 100, y: 0, width: 20, height: 200, blocksAudio: true };
  const glass = { ...wall, blocksAudio: false };
  assert.equal(
    isAudioBlockedByObstacles({ x: 50, y: 100 }, { x: 150, y: 100 }, [wall]),
    true
  );
  assert.equal(
    isAudioBlockedByObstacles({ x: 50, y: 100 }, { x: 150, y: 100 }, [glass]),
    false
  );
});

test("computes distance attenuation and obstacle muffling gain", () => {
  assert.equal(computeSpatialGain(0), 1);
  assert.equal(computeSpatialGain(20), 1);
  assert.equal(computeSpatialGain(60), 0.5);
  assert.equal(computeSpatialGain(100), 0);
  assert.equal(computeSpatialGain(150), 0);
  assert.equal(computeSpatialGain(20, { blocked: true }), 0.25);
  assert.equal(computeSpatialGain(60, { blocked: true, blockedFactor: 0.2 }), 0.1);
});
