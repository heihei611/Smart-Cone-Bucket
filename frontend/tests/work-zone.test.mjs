import test from 'node:test'
import assert from 'node:assert/strict'
import { nextTick } from 'vue'
import { setupFixture } from './sfc-fixture.mjs'
import { zonePoints, workZones, eligible, drivePath, lengthOf, atDistance, drivePhase, meters } from '../src/map/work-zone.ts'

const coords = [[106.5,29.55],[106.501,29.55],[106.501,29.551]]
const event = {id:42,event_status:'active',title:'施工',geometry:{type:'LineString',coordinates:coords},location:{type:'Point',coordinates:[106.51,29.56]}}
test('drawing appends only segment points and task picking still sets the target', async () => {
  for (const allowRange of [true,false]) {
    const f = await setupFixture('../src/components/EventLocationPicker.vue', {
      allowRange, modelValue:event.location.coordinates, points:[coords[0]],
    })
    try {
      f.vm.drawing.value = true
      f.vm.pick(coords[1])
      assert.deepEqual(f.io.emitted, allowRange
        ? [['update:points', coords.slice(0,2)]]
        : [['update:modelValue', coords[1]]])
    } finally { f.cleanup() }
  }
})
test('event edits preserve untouched geometry, reject incomplete lines and explicitly clear only on request', async () => {
  const f = await setupFixture('../src/components/EventEditor.vue', {event})
  try {
    await f.vm.save()
    const body = i => JSON.parse(f.io.requests[i][1].body)
    assert.equal('geometry' in body(0),false)
    f.vm.points.value = [coords[0]]
    await f.vm.save()
    assert.equal(f.io.requests.length,1)
    f.vm.points.value = [...coords].reverse()
    await f.vm.save()
    assert.deepEqual(body(1).geometry.coordinates,[...coords].reverse())
    assert.equal(body(1).longitude,event.location.coordinates[0])
    f.vm.points.value = []
    await f.vm.save()
    assert.equal(body(2).geometry,null)
  } finally { f.cleanup() }
})
test('legacy points and unsupported geometry never become simulated lanes',()=>{
  for (const geometry of [null,undefined,event.location,{type:'Polygon',coordinates:[coords]},{type:'LineString',coordinates:[[106,29]]},{type:'LineString',coordinates:[[106,29],[0,92]]}]) {
    assert.deepEqual(zonePoints(geometry),[])
    assert.deepEqual(workZones([{...event,geometry}]),[])
  }
  assert.equal(workZones([event])[0].kind,'zone')
  for (const state of ['pending','active','closing','closed','invalid']) {
    assert.equal(eligible({...event,event_status:state}),['active','closing'].includes(state))
  }
})
test('distance along a bend, simulated approach, exit and reverse have stable endpoints',()=>{
  for (const reversed of [true,false]) {
    const path=drivePath(coords,reversed,300)
    assert.ok(Math.abs(lengthOf(path)-lengthOf(coords)-400)<.01)
    assert.ok(meters(atDistance(path,300),reversed?coords.at(-1):coords[0])<.01)
    assert.ok(meters(atDistance(path,300+lengthOf(coords)),reversed?coords[0]:coords.at(-1))<.01)
    assert.deepEqual(atDistance(path,2000),path.at(-1))
  }
  assert.equal(coords[0][0],106.5)
})
test('only same-direction approach within the threshold and the work area show an alert',()=>{
  for (const [remaining,phase] of [[201,'approach'],[200,'warning'],[0,'inside'],[-120,'inside'],[-121,'past']]) {
    assert.equal(drivePhase(false,remaining,120,200),phase)
    assert.equal(drivePhase(true,remaining,120,200),'opposite')
  }
})
test('read-only simulator updates its linked event, clears a removed segment and never writes data',async()=>{
  const f=await setupFixture('../src/views/VehicleSimulatorView.vue',{}, {events:[structuredClone(event)], updatedAt:'loaded'})
  try {
    assert.equal(f.vm.selected.value,42)
    f.vm.seek(40)
    assert.equal(f.vm.active.value,true)
    f.io.data.events[0].event_status='closing'
    await nextTick()
    assert.equal(f.vm.active.value,true)
    f.io.data.events[0].geometry.coordinates.push([106.503,29.551])
    await nextTick()
    assert.equal(f.vm.travelled.value,0)
    f.vm.toggle()
    f.io.data.events[0].event_status='closed'
    await nextTick()
    assert.equal(f.vm.running.value,false)
    assert.equal(f.vm.active.value,false)
    assert.equal(f.vm.marks.value.length,0)
    assert.equal(f.vm.shapes.value.length,0)
    assert.equal(f.io.requests.length,0)
  } finally {f.cleanup()}
})
test('example mode stays local even when a platform event arrives',async()=>{
  const f=await setupFixture('../src/views/VehicleSimulatorView.vue',{}, {events:[],updatedAt:'loaded'})
  try {
    assert.equal(f.vm.sample.value,true)
    f.io.data.events.push(event)
    await nextTick()
    assert.equal(f.vm.sample.value,true)
    assert.equal(f.io.data.events.length,1)
    assert.equal(f.io.requests.length,0)
    f.io.routeQuery.value = new URLSearchParams('event_id=42')
    await nextTick()
    assert.equal(f.vm.event.value.id,42)
  } finally {f.cleanup()}
})
