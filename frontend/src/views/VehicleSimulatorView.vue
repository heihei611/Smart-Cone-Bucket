<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { ElAlert, ElButton, ElOption, ElSelect, ElSlider, ElTag } from 'element-plus'
import RiskMap from '../components/RiskMap.vue'
import UiIcon from '../components/UiIcon.vue'
import { navigate, routeQuery } from '../router'
import { data } from '../services/data'
import { realtimeState } from '../services/realtime'
import { queryId } from '../services/navigation'
import { label } from '../services/labels'
import { session } from '../services/auth'
import type { RoadEvent } from '../types'
import type { Marker } from '../map/adapter'
import type { MapGeometry } from '../map/geometry'
import { atDistance, distanceText, drivePath, drivePhase, eligible, endpoints, lengthOf, workZones, zonePoints } from '../map/work-zone'

// Local fixture only. Never insert this example into the shared store or publish it.
const example: RoadEvent = {
  id: -1, event_code: 'DEMO-01', title: '示范路 · 路面养护', road_name: '示范路',
  event_type: 'road_maintenance', event_status: 'active', road_direction: '由西向东', lane: 2,
  location: { type: 'Point', coordinates: [106.5306,29.5654] },
  geometry: { type:'LineString', coordinates:[[106.5295,29.5652],[106.5306,29.5654],[106.5318,29.56545]] },
  description:null, severity:'medium', created_at:'', updated_at:'',
}
const map = ref<InstanceType<typeof RiskMap>>()
const options = computed(() => data.events.filter(eligible))
const selected = ref<number>()
watch([() => queryId(routeQuery.value, 'event_id'), options, () => data.updatedAt], ([requested, rows, updated], previous) => {
  if (requested && requested !== previous?.[0]) selected.value = requested
  if (selected.value === undefined && updated) selected.value = rows[0]?.id ?? -1
}, { immediate:true })
const sample = computed(() => selected.value === -1)
const event = computed(() => sample.value ? example : options.value.find(e => e.id === selected.value))
const line = computed(() => zonePoints(event.value?.geometry))
const zoneLength = computed(() => lengthOf(line.value))
const reverse = ref(false), speed = ref(40), approach = ref(300), threshold = ref(200)
const travelled = ref(0), running = ref(false)
const path = computed(() => drivePath(line.value, reverse.value, approach.value))
const total = computed(() => lengthOf(path.value))
const distance = computed(() => approach.value - travelled.value)
const phase = computed(() => drivePhase(reverse.value, distance.value, zoneLength.value, threshold.value))
const active = computed(() => !!event.value && ['inside','warning'].includes(phase.value))
const statusText = computed(() => {
  if (!event.value) return selected.value ? '当前路段已退出模拟' : '请选择路段'
  switch (phase.value) {
    case 'opposite': return '反向行驶 · 不触发提醒'
    case 'approach': return '距施工起点 ' + distanceText(distance.value)
    case 'warning': return '前方 ' + distanceText(distance.value) + ' 施工'
    case 'inside': return '施工路段内 · 剩余 ' + distanceText(zoneLength.value + distance.value)
    case 'past': return '已驶离施工范围'
  }
})
const shapes = computed<MapGeometry[]>(() => event.value ? [
  { id:'drive', kind:'drive', label:'模拟路线', geometry:{ type:'LineString', coordinates:path.value } },
  ...workZones([event.value]),
] : [])
const marks = computed<Marker[]>(() => !event.value ? [] : [
  ...endpoints(line.value),
  { id:event.value.id, kind:'event', label:event.value.title, eventType:event.value.event_type, position:event.value.location.coordinates, status:label(event.value.event_status) },
  { id:1, kind:'vehicle', label:'模拟车辆', position:atDistance(path.value,travelled.value), status:statusText.value },
])
let timer: ReturnType<typeof setInterval> | undefined
function pause() {
  clearInterval(timer)
  running.value = false
}
function reset() { pause(); travelled.value = 0 }
function toggle() {
  if (running.value) return pause()
  if (!event.value) return
  if (travelled.value >= total.value) reset()
  let last = performance.now()
  running.value = true
  timer = setInterval(() => {
    const now = performance.now()
    travelled.value = Math.min(total.value, travelled.value + (now-last)*speed.value/3600)
    last = now
    if (travelled.value >= total.value) pause()
  }, 100)
}
const track = computed(() => JSON.stringify([selected.value, line.value, reverse.value, approach.value]))
watch(track,reset,{flush:'sync'})
onUnmounted(pause)
const percent = computed(() => total.value ? travelled.value / total.value * 100 : 0)
function seek(value: number | number[]) {
  if (typeof value === 'number') { pause(); travelled.value = total.value * value / 100 }
}
const lane = computed(() => event.value?.lane ? '占用第 ' + event.value.lane + ' 车道' : '占用车道未填写')
const stale = computed(() => !sample.value && (realtimeState.value !== 'connected' || !!data.error))
</script>

<template>
  <section class="page-heading">
    <div><p class="eyebrow">施工预警 · 内部演示</p><h1>车辆模拟端</h1>
      <p class="muted">沿标注路段模拟行驶，验证同向提醒与反向过滤。仅做内部演示，不向真实车辆或设备发送指令。</p>
    </div>
    <ElButton @click="navigate('/events')">道路事件</ElButton>
  </section>
  <div class="sim">
    <section class="panel route-panel">
      <header class="sim-row">
        <ElSelect v-model="selected" aria-label="选择模拟路段" placeholder="选择模拟路段" filterable class="route-choice">
          <ElOption label="示例路线 · 示范路（本地）" :value="-1" />
          <ElOption v-for="e in options" :key="e.id" :value="e.id" :label="e.title+' · '+e.event_code" />
          <ElOption v-if="selected && !event" :value="selected" disabled label="原路段不可用，请重新选择" />
        </ElSelect>
        <ElTag :type="sample ? 'info' : 'success'">{{ sample ? '示例数据' : '平台事件' }}</ElTag>
        <ElButton :disabled="!event" @click="map?.fitBounds()">全程视野</ElButton>
      </header>
      <RiskMap v-if="event" ref="map" :key="track" :markers="marks" :geometries="shapes" />
      <div v-else class="sim-empty"><UiIcon name="vehicle" :size="48" /><h2>{{ data.loading ? '正在同步路段' : '暂无可用路线' }}</h2>
        <p>已关闭、已作废或清除范围的事件会退出模拟。请选择其他路段。</p>
        <ElButton @click="selected=-1">使用示例路线</ElButton>
      </div>
      <div class="map-legend"><span><i class="geometry-key drive"></i>模拟路线</span><span><i class="geometry-key zone"></i>施工范围</span><span>起 → 终　影响方向</span><span>紫色车辆为模拟位置</span></div>
      <div v-if="event" class="playback">
        <div class="sim-row"><ElButton type="primary" @click="toggle"><UiIcon :name="running?'pause':'play'" :size="17" />{{ running ? '暂停' : travelled >= total ? '重新行驶' : travelled ? '继续行驶' : '开始行驶' }}</ElButton>
          <ElButton @click="reset">重置</ElButton><span class="muted progress">{{ distanceText(travelled) }} / {{ distanceText(total) }}</span></div>
        <ElSlider :model-value="percent" :step="0.1" :show-tooltip="false" aria-label="模拟行驶进度" @pointerdown="pause" @input="seek" />
        <div class="sim-row ends"><span>出发</span><span>拖动进度条定位车辆</span><span>终点</span></div>
      </div>
    </section>
    <aside>
      <ElAlert v-if="stale" title="实时数据暂未同步，所示状态可能已过时" type="warning" :closable="false" />
      <section class="panel" :class="{warn:active}" aria-live="polite">
        <div class="sim-row"><UiIcon :name="active?'alarm':'vehicle'" :size="23" /><strong>车端提醒</strong><ElTag v-if="event && !sample">{{ label(event.event_status) }}</ElTag></div>
        <h2>{{ statusText }}</h2>
        <template v-if="event">
          <strong>{{ event.road_name || event.title }} · {{ event.road_direction || '按标注顺序' }}</strong>
          <p>{{ lane }} · 影响约 {{ distanceText(zoneLength) }}</p>
          <small v-if="reverse">仅验证反向过滤。行驶轨迹沿原折线逆向模拟。</small>
          <small v-else-if="active">请注意前方施工区域。此处为模拟提示。</small>
          <small v-else>进入起点前 {{ threshold }} 米后，同向车辆显示预警。</small>
          <p v-if="event.event_status==='closing'">待关闭复核，模拟提醒保留至事件正式关闭。</p>
          <ElButton v-if="!sample" link type="primary" @click="navigate('/events/'+event!.id)">查看关联事件 →</ElButton>
        </template>
      </section>
      <section class="panel settings">
        <h3>行驶设置</h3>
        <div class="direction"><ElButton :type="reverse?'default':'primary'" :aria-pressed="!reverse" @click="reverse=false">同向接近</ElButton><ElButton :type="reverse?'primary':'default'" :aria-pressed="reverse" @click="reverse=true">反向驶过</ElButton></div>
        <label>模拟车速 <b>{{ speed }} km/h</b></label>
        <ElSlider v-model="speed" :min="10" :max="120" :step="10" aria-label="模拟车速" />
        <label>起始距离 <ElSelect v-model="approach" aria-label="起始距离"><ElOption v-for="v in [100,300,500,1000]" :key="v" :label="distanceText(v)" :value="v" /></ElSelect></label>
        <label>提示距离 <ElSelect v-model="threshold" aria-label="提示距离"><ElOption v-for="v in [50,100,200,500]" :key="v" :label="distanceText(v)" :value="v" /></ElSelect></label>
        <small>示意路线按起终点延伸，数值仅用于演示。更换路线、方向或起始距离将重置进度。</small>
      </section>
      <section class="panel help">
        <strong>可选平台路段 · {{ options.length }}</strong>
        <p>在道路事件中绘制施工范围并激活。平台事件更新后自动同步，范围改变会重置行驶进度。</p>
        <ElButton v-if="session?.user.role!=='viewer'" type="primary" plain @click="navigate('/events?create=1')">创建道路事件</ElButton>
      </section>
    </aside>
  </div>
</template>
<style scoped>
.sim{display:grid;grid-template-columns:minmax(0,1fr) minmax(300px,32%);gap:18px;align-items:start}
.sim .panel{margin:0;min-width:0;padding:18px}
.sim .route-panel{padding:0;overflow:hidden}
.sim-row,.settings label,.direction{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.sim header,.playback{padding:16px 20px}
.sim .route-choice{flex:1;min-width:165px}
.sim .risk-map,.sim-empty{height:clamp(380px,53vh,700px);border-radius:0}
.sim-empty{display:grid;align-content:center;justify-items:center;padding:20px;text-align:center}
.sim .map-legend{padding:12px 20px;border-bottom:1px solid #eee6f2}
.sim .el-button+.el-button{margin:0}
.sim .el-button svg{margin-right:6px}
.progress{margin-left:auto;font-variant-numeric:tabular-nums}
.ends,.settings label{justify-content:space-between}
.ends,small{font-size:13px;color:#766882;line-height:1.6}
aside{min-width:0;display:grid;gap:14px;overflow-wrap:anywhere}
aside h2{color:var(--brand);font-size:clamp(20px,1.6vw,26px);margin:16px 0 10px}
aside h3{margin:0 0 14px}
aside p{margin:8px 0;line-height:1.55}
aside .warn{background:#fff6e9;border-color:#f1c794}
.warn h2,.warn svg{color:#a84409}
.direction .el-button{flex:1}
.settings label{margin-top:12px}
.settings b{color:var(--brand)}
.settings .el-select{width:125px}
.settings small{display:block;margin-top:15px}
.help p{font-size:14px;color:#766882}
@media(max-width:1050px){.sim{grid-template-columns:1fr}.sim .risk-map,.sim-empty{height:42vh;min-height:290px}}
@media(max-width:600px){.sim .route-choice{flex-basis:100%}.sim header,.playback{padding:12px}.progress{font-size:13px}}
</style>
