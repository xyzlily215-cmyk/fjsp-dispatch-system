import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyOperations, tradeoff } from '../src/utils/planComparison.js';

test('counts shared changes once and keeps impact, unchanged locks, additions and removals distinct', () => {
  const moved = { operationId: 'm', timeShiftMinutes: -10, machineChanged: true, impactType: 'HARD' };
  const data = classifyOperations({
    operations: [moved, moved, { operationId: 'f', frozen: true }, { operationId: 'i', impactType: 'DIRECT' },
      { operationId: 's', frozen: true, sequenceChanged: true }, { operationId: 'u' }],
    summary: { addedOperations: ['a'], removedOperations: ['r'] },
  });
  assert.equal(data.changed.length, 2);
  assert.equal(data.machines.length, 1);
  assert.deepEqual(data.frozen.map(x => x.operationId), ['f']);
  assert.equal(data.affected.length, 2);
  assert.equal(data.all.length, 7);
  assert.equal(data.smart.length, 6);
  assert.equal(data.added[0].isAdded, true);
  assert.equal(data.removed[0].isRemoved, true);
});

test('tradeoff uses both real KPI values and handles zero, tie and unavailable data', () => {
  const row = (minutes, count) => ({ v: { kpi: { weightedTardinessMinutes: minutes } }, groups: { changed: Array(count) } });
  assert.match(tradeoff(row(60, 1), row(0, 3)), /减少 60 分钟，多调整 2 道/);
  assert.match(tradeoff(row(0, 0), row(0, 0)), /加权拖期相同，调整工序数相同/);
  assert.match(tradeoff(row(null, 1), row(0, 3)), /缺少/);
  assert.equal(tradeoff(row(0, 1), {}), '');
});
