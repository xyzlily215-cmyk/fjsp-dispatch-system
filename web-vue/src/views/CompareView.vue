<template>
  <AsyncPage :loading="loading" :error="error" error-title="版本列表加载失败" loading-text="正在加载版本列表…" :empty="!versions.length">
    <template #empty>
    <div class="page-header"><div><h1>方案对比</h1><p>对比两个计划版本的逐工序差异</p></div></div>
    <section class="card"><EmptyScreen title="暂无计划版本" text="先创建基线排程。" /></section>
    </template>
    <div class="page-header">
      <div><h1>方案对比</h1><p>基准版本与候选版本的 KPI 与逐工序差异</p></div>
      <div class="buttons">
        <button class="btn" @click="runCompare">开始对比</button>
        <button class="btn" @click="exportCsv">导出候选版本 CSV</button>
      </div>
    </div>

    <section class="card section-card">
      <div class="toolbar"><div class="filters">
        <span class="filter-label">基准版本</span>
        <select class="field wide" v-model="selBaseline">
          <option v-for="v in versions" :key="v.id" :value="v.id">{{ v.versionCode }} · {{ v.status }} · {{ fmtDateTime(v.createdAt) }}</option>
        </select>
        <span class="filter-label" style="margin-left:10px">候选版本</span>
        <select class="field wide" v-model="selCandidate">
          <option v-for="v in versions" :key="v.id" :value="v.id">{{ v.versionCode }} · {{ v.status }} · {{ fmtDateTime(v.createdAt) }}</option>
        </select>
      </div></div>

      <div v-if="!canDiff" class="empty-screen" style="padding:30px">请选择两个不同的版本进行对比</div>
      <div v-else-if="diffLoading" class="loading-block"><div class="spin"></div><div>正在计算差异…</div></div>
      <ErrorBox v-else-if="diffError" :error="diffError" title="差异计算失败" />
      <template v-else-if="diff">
        <section v-if="groupVisible" class="decision">
          <header><h2>重调度方案选择</h2><button class="btn small" @click="runDiff">刷新方案状态</button></header>
          <p class="muted">同一事件与原计划，统一相对 {{ diff.baselineVersionCode }} 统计工序调整。</p>
          <div class="alternatives">
            <article v-for="row in groupRows" :key="row.type" :class="{ selected: row.v?.id === candidateId }">
              <header><h3>{{ row.type === 'LOCAL' ? '局部重排' : '完全重排' }}</h3>
                <span v-if="row.v" class="muted">{{ row.v.versionCode }} · <StatusTag :status="row.v.status" /></span>
              </header>
              <template v-if="row.groups">
                <dl>
                  <div><dt>加权拖期</dt><dd>{{ row.v.kpi?.weightedTardinessMinutes ?? '—' }} <small>分钟</small></dd></div>
                  <div><dt>延期订单</dt><dd>{{ row.v.kpi?.nTardy ?? '—' }} <small>单</small></dd></div>
                  <div v-for="key in ['changed','machines']" :key="key"><dt>{{ labels[key] }}</dt>
                    <dd><button class="metric" @click="inspect(row, key)" :aria-label="labels[key] + '，查看' + row.groups[key].length + '道工序'">{{ row.groups[key].length }} 道 ↗</button></dd></div>
                </dl>
                <details class="extra-kpi"><summary>更多指标</summary>
                  <p>总完工时间 {{ fmtMinutes(row.v.kpi?.cMaxMinutes) }} · 计划扰动 {{ row.v.kpi?.deltaPlan?.deltaPlan?.toFixed(3) ?? '—' }}</p>
                  <p>偏移 {{ row.d.summary?.timeShiftedCount ?? '—' }} 道 · 换序 {{ row.d.summary?.sequenceChangedCount ?? '—' }} 道</p>
                </details>
                <button class="btn small" @click="inspect(row, 'smart')">查看方案明细</button>
              </template>
              <ErrorBox v-else-if="row.error" :error="row.error" title="候选方案加载失败" />
              <p v-else-if="row.task" role="status"><StatusTag :status="row.task.status" /> · {{ row.task.taskCode }} · 尚无候选版本</p>
              <p v-else class="muted" role="status">{{ row.message }}</p>
            </article>
          </div>
          <div v-if="comparisonText" class="decision-note">
            <strong>{{ comparisonText }}</strong>
            <label>选择依据 <select class="field" v-model="priority"><option value="delivery">交期优先</option><option value="stability">少动原计划</option></select></label>
            <span>{{ preferenceText }}</span>
          </div>
        </section>
        <div class="compare-top">
          <div class="compare-score"><label>总完工时间 C_max</label><b>{{ fmtMinutes(kpi.cMaxMinutes) }}</b><br>
            <em :class="deltaInfo(kd.cMaxMinutes != null ? kd.cMaxMinutes / 60 : null).cls">{{ deltaInfo(kd.cMaxMinutes != null ? kd.cMaxMinutes / 60 : null).text }}</em></div>
          <div class="compare-score"><label>加权拖期</label><b>{{ fmtMinutes(kpi.weightedTardinessMinutes) }}</b><br>
            <em :class="deltaInfo(kd.weightedTardinessMinutes != null ? kd.weightedTardinessMinutes / 60 : null).cls">{{ deltaInfo(kd.weightedTardinessMinutes != null ? kd.weightedTardinessMinutes / 60 : null).text }}</em></div>
          <div class="compare-score"><label>延期订单数</label><b>{{ (kpi.nTardy ?? '-') + ' 单' }}</b><br>
            <em :class="deltaInfo(kd.nTardy).cls">{{ deltaInfo(kd.nTardy).text }}</em></div>
          <div class="compare-score"><label>计划扰动 Δ_plan</label><b>{{ deltaPlan !== null ? deltaPlan.toFixed(3) : '-' }}</b><br>
            <em>{{ summary.timeShiftedCount || 0 }} 偏移 / {{ summary.machineChangedCount || 0 }} 换机 / {{ summary.sequenceChangedCount || 0 }} 顺序</em></div>
        </div>
        <div class="section-pad" style="border-bottom:1px solid #ebeef5;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <strong ref="detailsHeading" tabindex="-1">工序明细 · {{ diff.candidateVersionCode }}</strong>
          <span class="muted">共有工序 {{ summary.comparedOperations ?? '—' }} 道</span>
          <div class="detail-counts">
            <button v-for="key in countKeys" :key="key" class="btn small" :aria-pressed="opFilter === key" @click="opFilter = key">{{ labels[key] }} {{ groups[key].length }}</button>
          </div>
          <select class="field" aria-label="筛选工序明细" v-model="opFilter" style="width:auto">
            <option v-for="(name, key) in labels" :key="key" :value="key">{{ name }}</option>
          </select>
        </div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>工序</th><th>原计划（{{ diff.baselineVersionCode }}）</th><th>候选方案（{{ diff.candidateVersionCode }}）</th><th>变更类型</th><th>影响原因</th><th>状态</th></tr></thead>
          <tbody>
            <tr v-for="o in displayOps" :key="o.operationId">
              <td>
                {{ o.operationId }}
                <span v-if="o.isAdded" class="tag green">新增</span>
                <span v-if="o.isRemoved" class="tag red">移除</span>
              </td>
              <td>{{ o.oldMachineId || '-' }}<br><span class="muted">{{ fmtDateTime(o.oldStartAt) }}</span></td>
              <td>{{ o.newMachineId || '-' }}<br><span class="muted">{{ fmtDateTime(o.newStartAt) }}</span></td>
              <td><span v-for="t in changeTags(o)" :key="t.text" class="tag" :class="t.color">{{ t.text }}</span></td>
              <td>
                <span v-if="o.impactType" class="tag purple">{{ impactText(o.impactType) }}</span>
                <span v-else class="muted">-</span>
                <template v-if="o.reasonCode"><br><span class="muted">{{ reasonText(o.reasonCode) }}</span></template>
              </td>
              <td>
                <span v-if="o.isAdded || o.isRemoved" class="muted">—</span>
                <span v-else-if="o.timeShiftMinutes || o.machineChanged || o.sequenceChanged" class="tag blue">已调整</span>
                <span v-else-if="o.frozen" class="tag gray">冻结未动</span>
                <span v-else class="tag green">保持</span>
              </td>
            </tr>
            <tr v-if="!displayOps.length"><td colspan="6" style="text-align:center;color:#909399">当前筛选下没有符合条件的工序</td></tr>
          </tbody>
        </table></div>

      </template>
    </section>
    <AiInsightCard title="AI 方案顾问" :actions="aiActions" style="margin-top:12px" />
  </AsyncPage>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue';
import { classifyOperations, tradeoff } from '../utils/planComparison';
import { Api } from '../api';
import { toast, toastErr } from '../utils/ui';
import { fmtDateTime, fmtMinutes, impactText, reasonText } from '../utils/format';
import { useSharedStore } from '../stores/shared';
import StatusTag from '../components/StatusTag.vue';
import ErrorBox from '../components/ErrorBox.vue';
import EmptyScreen from '../components/EmptyScreen.vue';
import AiInsightCard from '../components/AiInsightCard.vue';

const shared = useSharedStore();

const loading = ref(true);
const error = ref(null);
const versions = ref([]);
/* sel* 为下拉框当前选择；baselineId/candidateId 为已提交对比的版本（点「开始对比」或组内「设为候选」才生效） */
const selBaseline = ref(null);
const selCandidate = ref(null);
const baselineId = ref(null);
const candidateId = ref(null);

const diff = ref(null);
const candVer = ref(null);

/* 页内 AI 卡片：把当前选择的两个版本交给副驾做对比解读与推荐（可解释性） */
const aiActions = [{
  label: 'AI 推荐方案',
  primary: true,
  prompt: () => {
    if (!selBaseline.value || !selCandidate.value || selBaseline.value === selCandidate.value) {
      return '请先在下拉框选择两个不同的版本（基准与候选），然后告诉我两个版本的 id，我来对比并给出推荐。';
    }
    return `请用 fjsp_compare_plans 对比基准版本（id=${selBaseline.value}）与候选版本（id=${selCandidate.value}），给出推荐意见：推荐采用哪个版本？理由要说清 KPI 差值（makespan、加权拖期、拖期订单数）、扰动率 Delta_plan 与换机/换序/平移数量，以及需要关注的风险点。`;
  },
}];
const diffLoading = ref(false);
const diffError = ref(null);

const groupVisible = ref(false);
const groupRows = ref([]);

const canDiff = computed(() => baselineId.value && candidateId.value && baselineId.value !== candidateId.value);
const kpi = computed(() => (candVer.value && candVer.value.kpi) || {});
const kd = computed(() => (diff.value && diff.value.kpiDiff) || {});
const summary = computed(() => (diff.value && diff.value.summary) || {});
const deltaPlan = computed(() => (kpi.value.deltaPlan ? kpi.value.deltaPlan.deltaPlan : null));
const groups = computed(() => classifyOperations(diff.value));
const labels = { smart: '变化、冻结与受影响', changed: '实际调整', machines: '换机', frozen: '冻结未动', affected: '受影响（共有工序）', added: '新增', removed: '移除', all: '全部工序' };
const countKeys = ['changed', 'machines', 'frozen', 'affected', 'added', 'removed'];
const opFilter = ref('smart');
const displayOps = computed(() => groups.value[opFilter.value]);
const priority = ref('delivery');
const detailsHeading = ref(null);
const comparisonText = computed(() => tradeoff(groupRows.value[0], groupRows.value[1]));
const preferenceText = computed(() => {
  const [local, full] = groupRows.value;
  if (!local?.groups || !full?.groups) return '';
  const delivery = priority.value === 'delivery';
  const a = delivery ? local.v.kpi?.weightedTardinessMinutes : local.groups.changed.length;
  const b = delivery ? full.v.kpi?.weightedTardinessMinutes : full.groups.changed.length;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return '此项数据不足。';
  if (a === b) return '两套方案在此项上持平。';
  return (a < b ? '局部重排' : '完全重排') + (delivery ? '的加权拖期更低。' : '调整的工序更少。');
});

function deltaInfo(v, invert = true) {
  if (v == null) return { cls: '', text: '—' };
  if (v === 0) return { cls: 'good', text: '±0' };
  const better = invert ? v < 0 : v > 0;
  return { cls: better ? 'good' : 'bad', text: (v > 0 ? '+' : '') + (typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(3) : v) };
}

function changeTags(o) {
  const tags = [];
  if (o.machineChanged) tags.push({ text: '换机', color: 'red' });
  if (o.sequenceChanged) tags.push({ text: '顺序变化', color: 'orange' });
  if (o.timeShiftMinutes) tags.push({ text: `偏移 ${o.timeShiftMinutes > 0 ? '+' : ''}${o.timeShiftMinutes}min`, color: 'blue' });
  if (o.isRemoved) tags.push({ text: '移除', color: 'red' });
  if (o.isAdded) tags.push({ text: '新增', color: 'green' });
  if (!tags.length) tags.push({ text: '不变', color: 'gray' });
  return tags;
}

let generation = 0;
async function runDiff() {
  const token = ++generation;
  diff.value = null; candVer.value = null; diffError.value = null;
  groupVisible.value = false; groupRows.value = []; opFilter.value = 'smart';
  diffLoading.value = Boolean(canDiff.value);
  if (!canDiff.value) return;
  try {
    const [d, v] = await Promise.all([Api.diff(candidateId.value, baselineId.value), Api.planVersion(candidateId.value)]);
    if (token !== generation) return;
    diff.value = d; candVer.value = v;
    if (v.parentId === baselineId.value && ['LOCAL', 'FULL'].includes(v.candidateType)) loadGroup(v, d, token);
  } catch (e) {
    if (token === generation) diffError.value = e;
  } finally {
    if (token === generation) diffLoading.value = false;
  }
}

async function loadGroup(v, d, token) {
  const other = v.candidateType === 'LOCAL' ? 'FULL' : 'LOCAL';
  const current = { type: v.candidateType, v, d, groups: classifyOperations(d) };
  const peer = { type: other, message: '正在查询另一套方案…' };
  const setRows = () => {
    if (token === generation) groupRows.value = v.candidateType === 'LOCAL' ? [current, { ...peer }] : [{ ...peer }, current];
  };
  groupVisible.value = true;
  setRows();
  const base = baselineId.value;
  try {
    let otherVersion;
    if (v.taskId) {
      const [task] = await Api.comparisonPeer(v.taskId);
      peer.task = task;
      if (task?.planVersionId) otherVersion = await Api.planVersion(task.planVersionId);
      peer.message = '同一事件与原计划下暂无此模式的求解任务。';
    } else {
      // Older versions can lack task links; compare recorded versions only.
      otherVersion = versions.value.find(x => v.candidateGroupId && x.candidateGroupId === v.candidateGroupId && x.parentId === v.parentId && x.candidateType === other);
      peer.message = '历史版本缺少任务关联，无法确认另一套方案状态。';
    }
    if (otherVersion && token === generation) {
      peer.v = otherVersion;
      peer.d = await Api.diff(otherVersion.id, base);
      peer.groups = classifyOperations(peer.d);
      if (token === generation && !versions.value.some(x => x.id === otherVersion.id)) versions.value.push(otherVersion);
    }
  } catch (e) { peer.error = e; }
  setRows();
}

function runCompare() {
  baselineId.value = selBaseline.value;
  candidateId.value = selCandidate.value;
  runDiff();
}

async function inspect(row, filter) {
  // Reuse the already compared result and keep both cards relative to the same baseline.
  selBaseline.value = baselineId.value;
  selCandidate.value = candidateId.value = row.v.id;
  candVer.value = row.v; diff.value = row.d;
  opFilter.value = filter;
  await nextTick();
  detailsHeading.value?.focus({ preventScroll: true });
  detailsHeading.value?.scrollIntoView({ block: 'center' });
}

async function exportCsv() {
  try {
    await Api.exportPlanVersion(selCandidate.value);
    toast('CSV 已开始下载');
  } catch (e) { toastErr(e, '导出失败'); }
}

onMounted(async () => {
  loading.value = true; error.value = null;
  try {
    const first = await Api.planVersionsPage(0, 100);
    versions.value = first.items.slice();
    for (let page = 1; page < first.totalPages; page++) {
      versions.value.push(...(await Api.planVersionsPage(page, 100)).items);
    }
  } catch (e) {
    error.value = e;
    loading.value = false;
    return;
  }
  loading.value = false;
  if (!versions.value.length) return;

  /* 跨页预选参数消费一次后清除 */
  let b = shared.compareBaselineId;
  let c = shared.compareCandidateId;
  shared.compareBaselineId = null;
  shared.compareCandidateId = null;

  if (!versions.value.some(v => v.id === c)) c = versions.value[0].id;
  if (!versions.value.some(v => v.id === b)) {
    const cand = versions.value.find(v => v.id === c);
    b = (cand && cand.parentId && versions.value.some(v => v.id === cand.parentId))
      ? cand.parentId
      : (versions.value.find(v => v.id !== c) || {}).id;
  }
  selBaseline.value = baselineId.value = b;
  selCandidate.value = candidateId.value = c;
  runDiff();
});
</script>

<style scoped>
.decision { padding: 16px 20px; border-bottom: 1px solid var(--line); }
.decision header, .decision-note, .detail-counts { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.decision header { justify-content: space-between; }
.decision h2, .decision h3, .decision dd { margin: 0; }
.decision h2 { font-size: 16px; }
.decision h3 { font-size: 15px; }
.alternatives { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px; }
.alternatives article { border: 1px solid var(--line); border-radius: 8px; padding: 14px; }
.alternatives .selected { border-color: #90b7ee; }
.alternatives dl { display: grid; grid-template-columns: repeat(auto-fit,minmax(85px,1fr)); gap: 10px; }
.alternatives dt { color: var(--muted); font-size: 12px; }
.alternatives dd { font-weight: 600; font-size: 17px; }
.alternatives small { font-size: 12px; }
.extra-kpi { margin-bottom: 10px; color: var(--muted); }
.extra-kpi summary { cursor: pointer; }
.metric { padding: 0; border: 0; background: transparent; color: #0958d9; font: inherit; cursor: pointer; }
.decision-note { margin-top: 12px; padding: 10px; background: #f1f6fb; }
.decision-note strong { width: 100%; }
.detail-counts { gap: 5px; }
.detail-counts button[aria-pressed="true"] { background: var(--blue); color: white; }
@media (max-width: 760px) { .alternatives { grid-template-columns: 1fr; } }
</style>
