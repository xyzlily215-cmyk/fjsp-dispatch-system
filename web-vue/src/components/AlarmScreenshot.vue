<template>
  <section class="card alarm-tools" aria-label="告警截图识别">
    <header class="alarm-head">
      <div>
        <h2>{{ preview && !applied ? '核对告警截图' : '从告警截图填写' }}</h2>
        <p class="muted">选择单条告警截图后，原图将发送给 DeepSeek Flash 识别。</p>
      </div>
      <div class="alarm-actions">
        <button v-if="preview && !applied" type="button" class="btn" @click="cancelReview">返回手工表单</button>
        <button v-if="applied" type="button" class="btn" @click="zoom.showModal()">查看原图</button>
        <button class="btn" type="button" :disabled="busy || disabled" @click="picker.click()">{{ preview ? '更换截图' : '选择告警截图' }}</button>
        <input hidden ref="picker" type="file" aria-label="选择告警截图" accept="image/png,image/jpeg,image/webp" @change="select">
      </div>
    </header>
    <div v-if="preview && !applied" class="review-layout">
      <figure>
        <figcaption><strong>告警原图</strong><span>{{ selectedFile?.name }}</span></figcaption>
        <button class="preview-frame" type="button" aria-label="放大查看告警原图" @click="zoom.showModal()">
          <img :src="preview" alt="待核对的设备告警原图">
          <span>放大查看</span>
        </button>
      </figure>
      <div class="result-pane">
        <h3>识别结果</h3>
        <p role="status" class="muted">{{ status }}</p>
        <div v-if="draft" class="alarm-fields">
          <label>设备编号
            <select v-model="draft.machineId" class="field">
              <option value="">请选择图中设备</option>
              <option v-for="m in machines" :key="m.machineId" :value="m.machineId">{{ m.machineId }}</option>
            </select>
            <small v-if="!draft.machineId">{{ machineHint }}</small>
          </label>
          <label>报警时间（北京时间）
            <input class="field" v-model="draft.occurredAt" type="datetime-local" step="1">
            <small v-if="!draft.occurredAt">待确认 · 请补充报警时间</small>
          </label>
          <label>告警内容
            <textarea class="field" v-model="draft.note" placeholder="请对照原图填写"></textarea>
          </label>
          <label>预计维修时长（分钟）
            <input class="field" v-model="draft.repairDurationMinutes" type="number" min="1" step="1" placeholder="请向现场确认">
            <small v-if="!draft.repairDurationMinutes">{{ durationHint }}</small>
          </label>
          <button class="btn primary apply" type="button" @click="apply">确认并回填故障表单</button>
        </div>
        <button v-if="error && !busy" class="btn" type="button" @click="recognize">重新识别</button>
      </div>
    </div>
    <p v-if="error" class="error-box" role="alert">{{ error }}</p>
    <dialog ref="zoom" aria-label="告警原图" @click.self="zoom.close()">
      <div class="zoom-head"><strong>告警原图</strong><button type="button" class="btn" @click="zoom.close()">关闭</button></div>
      <div class="zoom-image"><img v-if="preview" :src="preview" alt="放大的设备告警原图"></div>
    </dialog>
  </section>
</template>

<script setup>
import { onBeforeUnmount, ref } from 'vue';
import { recognizeAlarmScreenshot } from '../api/agent';
const props = defineProps({ machines: { type: Array, required: true }, disabled: Boolean });
const emit = defineEmits(['apply', 'review']);
const preview = ref('');
const picker = ref(null);
const zoom = ref(null);
const applied = ref(false);
const machineHint = ref('');
const durationHint = ref('');
let selectedFile;
const draft = ref(null);
const busy = ref(false);
const error = ref('');
const status = ref('');
let active = 0;
let controller;

function cleanup() {
  active++;
  controller?.abort();
  selectedFile = null;
  if (preview.value) URL.revokeObjectURL(preview.value);
  preview.value = '';
}
onBeforeUnmount(cleanup);

async function select(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  error.value = ''; status.value = '';
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    error.value = '请选择 10 MB 以内的 PNG、JPEG 或 WebP 截图。'; return;
  }
  cleanup();
  applied.value = false;
  draft.value = null;
  selectedFile = file;
  emit('review', true);
  preview.value = URL.createObjectURL(file);
  await recognize();
}
async function recognize() {
  if (!selectedFile || busy.value) return;
  const run = active;
  controller = new AbortController();
  busy.value = true;
  error.value = '';
  status.value = 'DeepSeek Flash 正在识别告警截图…';
  try {
    const fields = await recognizeAlarmScreenshot(selectedFile, controller.signal);
    if (run !== active) return;
    const machine = props.machines.find(m => m.machineId.toUpperCase() === fields.machineId?.trim().toUpperCase());
    draft.value = {
      machineId: machine?.machineId || '', occurredAt: fields.occurredAt || '',
      repairDurationMinutes: fields.repairDurationMinutes ?? '', note: fields.note || '',
    };
    machineHint.value = fields.machineId && !machine
      ? '待确认 · ' + fields.machineId + ' 未匹配设备台账，请选择设备'
      : '待确认 · 请选择故障设备';
    durationHint.value = fields.repairDurationMinutes == null
      ? '待确认 · 截图未提供明确的预计停机时长'
      : '待确认 · 请填写预计维修时长';
    status.value = '请对照原图校对，可先回填，再补齐必填项。';
  } catch (err) {
    if (run === active) {
      status.value = '';
      error.value = err.message || '截图识别失败，请稍后重试或手动登记。';
    }
  } finally {
    if (run === active) busy.value = false;
  }
}
function cancelReview() {
  cleanup();
  busy.value = false;
  applied.value = false;
  draft.value = null;
  error.value = '';
  emit('review', false);
}
function apply() {
  emit('apply', { ...draft.value }, { machine: machineHint.value, duration: durationHint.value });
  applied.value = true;
  draft.value = null;
  status.value = '已回填。请检查下方表单，补齐必填项后登记。';
}
</script>

<style scoped>
.alarm-tools { margin-bottom: 14px; container-type: inline-size; }
.alarm-head, figcaption, .zoom-head, .alarm-actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.alarm-head { padding: 18px 20px; flex-wrap: wrap; }
.alarm-actions { flex-wrap: wrap; justify-content: flex-start; gap: 8px; }
h2, h3 { margin: 0; font-size: 16px; }
.alarm-head p, .result-pane p { margin: 5px 0 0; }
.review-layout { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); border-top: 1px solid var(--el-border-color); }
figure { margin: 0; padding: 18px 20px; background: #f6f8fb; }
figcaption { margin-bottom: 12px; }
figcaption span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #58687b; font-size: 12px; }
figcaption strong { flex: none; }
.preview-frame { position: relative; display: grid; place-items: center; width: 100%; min-height: 200px; padding: 12px 12px 36px; border: 1px solid #d4dde8; border-radius: 6px; background: #fff; cursor: zoom-in; }
.preview-frame img { max-width: 100%; max-height: 390px; }
.preview-frame span { position: absolute; bottom: 8px; right: 12px; color: #305785; font-size: 12px; }
.result-pane { min-width: 0; padding: 18px 20px; }
.alarm-fields { display: grid; gap: 12px; margin-top: 14px; }
.alarm-fields label { display: grid; gap: 5px; }
.alarm-fields .field { width: 100%; min-width: 0; }
.alarm-fields small { color: #89530a; }
.apply { justify-self: start; }
dialog { width: max-content; max-width: 92vw; padding: 16px; border: 0; border-radius: 10px; }
dialog::backdrop { background: rgb(23 38 55 / 65%); }
.zoom-image { max-height: 75vh; overflow: auto; margin-top: 12px; }
.zoom-image img { display: block; max-width: none; }
@container (max-width: 660px) { .review-layout { grid-template-columns: minmax(0, 1fr); } .preview-frame { min-height: 120px; } }
</style>
