// The diff API reports shared operations in operations; additions and removals are separate ID lists.
export function classifyOperations(diff) {
  const groups = { all: [], smart: [], changed: [], machines: [], frozen: [], affected: [], added: [], removed: [] };
  const seen = new Set();
  function add(row, categories) {
    if (seen.has(row.operationId)) return;
    seen.add(row.operationId);
    groups.all.push(row);
    if (categories.length) groups.smart.push(row);
    for (const name of categories) groups[name].push(row);
  }
  for (const id of diff?.summary?.addedOperations || []) add({ operationId: id, isAdded: true }, ['added']);
  for (const id of diff?.summary?.removedOperations || []) add({ operationId: id, isRemoved: true }, ['removed']);
  for (const row of diff?.operations || []) {
    const categories = [];
    const adjusted = Boolean(row.timeShiftMinutes || row.machineChanged || row.sequenceChanged);
    if (adjusted) categories.push('changed');
    if (row.machineChanged) categories.push('machines');
    if (row.frozen && !adjusted) categories.push('frozen');
    if (row.impactType) categories.push('affected');
    add(row, categories);
  }
  return groups;
}

export function tradeoff(local, full) {
  if (!local?.groups || !full?.groups) return '';
  const l = local.v.kpi?.weightedTardinessMinutes, f = full.v.kpi?.weightedTardinessMinutes;
  if (!Number.isFinite(l) || !Number.isFinite(f)) return '缺少加权拖期数据，暂无法判断交期差异。';
  const delta = f - l;
  const moves = full.groups.changed.length - local.groups.changed.length;
  const delivery = delta === 0 ? '加权拖期相同' : '加权拖期' + (delta < 0 ? '减少 ' : '增加 ') + Math.abs(delta).toLocaleString('zh-CN') + ' 分钟';
  const stability = moves === 0 ? '调整工序数相同' : (moves < 0 ? '少调整 ' : '多调整 ') + Math.abs(moves) + ' 道工序';
  return '完全重排相对局部重排，' + delivery + '，' + stability + '。';
}
