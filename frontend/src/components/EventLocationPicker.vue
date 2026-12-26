<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElButton } from 'element-plus'
import RiskMap from './RiskMap.vue'
import MapSearch from './MapSearch.vue'
import UiIcon from './UiIcon.vue'
import MapWorkspace from './MapWorkspace.vue'
import { data } from '../services/data'
import type { SearchArea } from '../map/search-area'
import type { Marker } from '../map/adapter'
import type { Coordinate } from '../map/projection'
import { endpoints, lengthOf, distanceText, maxPoints } from '../map/work-zone'
import type { MapGeometry } from '../map/geometry'
import { validCoordinate } from '../map/projection'
const props = defineProps<{ modelValue?: Coordinate; points?: Coordinate[]; allowRange?: boolean; purpose?: 'event' | 'task'; eventType?: string; reference?: Coordinate; initialArea?: SearchArea; disabled?: boolean }>()
const emit = defineEmits<{ 'update:points': [points: Coordinate[]]; 'update:modelValue': [position: Coordinate | undefined] }>()
const drawing = ref(false)
const points = computed(() => props.points ?? [])
const info = ref('')
const shapes = computed<MapGeometry[]>(() => points.value.length < 2 ? [] : [{
  id: 'draw', kind: 'zone', label: '施工范围', geometry: { type: 'LineString', coordinates: points.value },
}])
function changePoints(next: Coordinate[]) {
  info.value = ''
  emit('update:points', next)
}
const area = ref<SearchArea | undefined>(props.initialArea), searchBox = ref<InstanceType<typeof MapSearch>>()
const selectedLabel = computed(() => props.purpose === 'task' ? '已选任务目标点' : '已选事件位置')
const focus = ref<Marker | undefined>(props.modelValue ? { id: -1, kind: props.purpose === 'task' ? 'task_target' : 'event', label: selectedLabel.value, eventType:props.eventType, position: props.modelValue, status: '本次标注' } : undefined)
watch(() => props.reference, point => { if (point && !props.modelValue) focus.value={id:-3,kind:'event',label:'关联事件现场',position:point,status:'位置参考',zoom:17} }, {immediate:true})
const markers = computed<Marker[]>(() => [
  ...endpoints(points.value),
  ...data.devices.flatMap(device => {
    const position = data.statuses.get(device.id)?.current_position?.coordinates
    return position && validCoordinate(position) ? [{ id: device.id, kind: device.device_type, label: device.name, position, status: '现场参考位置' }] : []
  }),
  ...(props.reference ? [{id:-3,kind:'event' as const,label:'关联事件现场',position:props.reference,status:'关联事件位置'}] : []),
  ...(props.modelValue ? [{ id: -1, kind: (props.purpose === 'task' ? 'task_target' : 'event') as Marker['kind'], label: selectedLabel.value, eventType:props.eventType, position: props.modelValue, status: '本次标注' }] : []),
])
function changeArea(value?: SearchArea) { area.value = value; focus.value = undefined }
function pick(point: Coordinate) {
  if (props.disabled || !validCoordinate(point)) return
  searchBox.value?.cancel()
  const coordinate: Coordinate = [Number(point[0].toFixed(8)), Number(point[1].toFixed(8))]
  if (drawing.value && props.allowRange) {
    if (points.value.length >= maxPoints) { info.value = '已达到 128 个点'; return }
    if (points.value.at(-1)?.every((v,i) => v === coordinate[i])) { info.value = '请选取不同位置'; return }
    changePoints([...points.value, coordinate])
  } else emit('update:modelValue', coordinate)
  focus.value = undefined
}
function clear() { if (props.disabled) return; drawing.value = false; searchBox.value?.cancel(); focus.value = undefined; emit('update:modelValue', undefined) }
function locateSelection() {
  if (props.modelValue) focus.value = {id:-1,kind:props.purpose === 'task' ? 'task_target' : 'event',label:selectedLabel.value,position:props.modelValue,status:'本次标注',zoom:18}
}
</script>
<template>
  <section class="event-location-picker">
    <MapWorkspace :title="purpose === 'task' ? '选择本次计划布设的位置' : '先在地图上确定事件位置'" :subtitle="purpose === 'task' ? '标注任务目标点' : '第 1 步 · 定位现场'" :disabled="disabled" :return-label="purpose === 'task' ? '返回任务信息' : '返回事件信息'" hint="标注和搜索视野会保留，返回后填写信息并保存。">
    <template #actions><ElButton v-if="modelValue" native-type="button" :disabled="disabled" @click="locateSelection">回到标注点</ElButton></template>
    <MapSearch ref="searchBox" :events="[]" :area="area" @area="changeArea" @reset="changeArea()" />
    <p class="location-picker-tip">搜索城市、道路或服务区后，放大地图点击现场位置。{{ purpose === 'task' ? '根据现场方案选择目标点，地图不自动推断安全布设位置。' : '定位地点不会自动保存，仍需确认标注点。' }}</p>
    <div v-if="allowRange" class="draw-tools">
      <ElButton native-type="button" :type="drawing ? 'default' : 'primary'" @click="drawing=false">事件点</ElButton>
      <ElButton native-type="button" :type="drawing ? 'primary' : 'default'" :disabled="!modelValue" @click="drawing=true">绘制施工范围</ElButton>
      <ElButton native-type="button" :disabled="!points.length" @click="changePoints(points.slice(0,-1))">撤回</ElButton>
      <ElButton native-type="button" :disabled="points.length<2" @click="changePoints([...points].reverse())">反转起终点</ElButton>
      <ElButton native-type="button" :disabled="!points.length" @click="changePoints([])">清除范围</ElButton>
      <small role="status">{{ info || (drawing ? '按行驶方向依次点选起点、途经点和终点，最后一点即终点。' : '先标注事件点，再按需绘制施工路段。') }}
        <b v-if="points.length">{{ points.length }} 个点 · 约 {{ distanceText(lengthOf(points)) }}</b>
      </small>
    </div>
    <div class="location-picker-map"><RiskMap :markers="markers" :geometries="shapes" :focus="focus" :area="area" pickable @pick="pick" /></div>
    <footer class="location-selection" :class="{'has-location':modelValue}"><UiIcon name="location" :size="20" /><div><strong>{{ modelValue ? selectedLabel : '等待你在地图上标注' }}</strong><span v-if="modelValue">{{ Math.abs(modelValue[0]).toFixed(6) }}° {{ modelValue[0] < 0 ? 'W' : 'E' }} / {{ Math.abs(modelValue[1]).toFixed(6) }}° {{ modelValue[1] < 0 ? 'S' : 'N' }}</span><span v-else>{{ purpose === 'task' ? '选好位置后返回填写任务信息' : '选好位置后返回填写事件信息' }}</span></div><ElButton v-if="modelValue" native-type="button" text :disabled="disabled" @click="clear">清除标注</ElButton></footer>
    </MapWorkspace>
  </section>
</template>
<style scoped>
.draw-tools {display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:8px 0 10px}
.draw-tools .el-button {margin:0;padding:7px 10px}
.draw-tools small {width:100%;color:#715e7b}
.draw-tools b {color:var(--brand)}
</style>
