<template>
  <section class="cases" aria-label="历史处置参考">
    <h3>历史处置参考</h3>
    <p v-if="loading" role="status">正在查找与 {{ event.eventCode }} 相似的处置记录…</p>
    <p v-else-if="error" role="alert">经验检索暂不可用。可继续选择重调度模式。 <button class="btn small" @click="load">重试</button></p>
    <template v-else-if="result">
      <p v-if="!result.records.length" role="status">暂无足够相似的历史处置。可选择「两种都算」，根据本次求解结果比较。</p>
      <template v-else>
        <p v-if="result.recommendation"><b>历史参考模式：{{ statusTagInfo(result.recommendation.mode)[1] }}</b> · {{ result.recommendation.reason }}</p>
        <p v-else>找到相关案例，但处置结果不足以支持模式推荐。</p>
        <details v-for="(r, i) in result.records" :key="r.id || i" :open="i === 0">
          <summary>{{ statusTagInfo(r.eventType)[1] }} · {{ r.machineId || '设备未记录' }} · {{ fmtDateTime(r.ts) }}</summary>
          <dl>
            <dt>历史记录</dt><dd>{{ r.note || '—' }}</dd>
            <dt>相同条件</dt><dd>{{ r.evidence?.same?.join('；') || '—' }}</dd>
            <dt>已知差异</dt><dd>{{ r.evidence?.different?.join('；') || '—' }}</dd>
            <dt>处置模式</dt><dd>{{ statusTagInfo(r.mode)[1] }}</dd>
            <dt>求解 / 发布</dt><dd>{{ r.resultStatus === 'FEASIBLE' ? '可行' : r.resultStatus === 'INFEASIBLE' ? '不可行' : r.resultStatus || '—' }} / {{ r.published == null ? '—' : r.published ? '已发布' : '未发布' }}</dd>
            <dt>执行反馈</dt><dd>{{ outcomes[r.effectiveOutcome] || '—' }}</dd>
            <dt>加权拖期差值</dt><dd>{{ r.kpiDiff?.weightedTardinessMinutes == null ? '—' : r.kpiDiff.weightedTardinessMinutes + ' 分钟' }}</dd>
          </dl>
        </details>
      </template>
    </template>
  </section>
</template>

<script setup>
import { ref, watch, onBeforeUnmount } from 'vue';
import { queryExperience } from '../api/agent';
import { fmtDateTime, statusTagInfo } from '../utils/format';
const props = defineProps({ event: { type: Object, required: true } });
const result = ref(null);
const error = ref(false);
const loading = ref(false);
const outcomes = { success: '成功', partial: '部分完成', failed: '失败', rejected: '被驳回', reworked: '返工' };
let generation = 0;
async function load() {
  const run = ++generation;
  loading.value = true; result.value = null; error.value = false;
  const e = props.event;
  try {
    const response = await queryExperience({
      eventType: e.eventType, query: [e.eventType, e.machineId, e.note].filter(Boolean).join(' '),
      machineId: e.machineId || undefined, note: e.note || '', repairDurationMinutes: e.repairDurationMinutes ?? undefined,
      limit: 5,
    });
    if (run === generation) result.value = response;
  } catch {
    if (run === generation) error.value = true;
  } finally {
    if (run === generation) loading.value = false;
  }
}
watch(() => props.event, load, { immediate: true });
onBeforeUnmount(() => { generation++; });
</script>

<style scoped>
.cases { margin-bottom: 16px; border: 1px solid var(--line); border-radius: 8px; padding: 12px 16px; background: #f7f9fc; }
.cases h3 { margin: 0; font-size: 15px; }
.cases p { margin: 6px 0; }
details { padding: 8px 0; border-top: 1px solid var(--line); }
summary { cursor: pointer; color: #28486b; }
dl { display: grid; grid-template-columns: 7em minmax(0,1fr); gap: 5px 10px; margin: 9px 0 0; }
dt { color: var(--muted); } dd { margin: 0; overflow-wrap: anywhere; }
</style>
