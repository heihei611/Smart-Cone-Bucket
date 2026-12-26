import type { RoadEvent, ObservedLine } from '../types'
import type { Coordinate } from './projection'
import type { MapGeometry } from './geometry'
import type { Marker } from './adapter'

export const maxPoints = 128
export function zonePoints(geometry: unknown): Coordinate[] {
  const line = geometry as Partial<ObservedLine> | null
  const points = line?.coordinates
  if (line?.type !== 'LineString' || !Array.isArray(points) || points.length < 2 || points.length > maxPoints) return []
  if (!points.every(p => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Math.abs(p[0]) <= 180
      && Number.isFinite(p[1]) && Math.abs(p[1]) <= 90)) return []
  if (points.some((p,i) => i > 0 && points[i-1]![0] === p[0] && points[i-1]![1] === p[1])) return []
  return [...points]
}

export function workZones(events: readonly RoadEvent[]): MapGeometry[] {
  return events.flatMap(event => {
    const coordinates = zonePoints(event.geometry)
    return coordinates.length ? [{
      id: 'zone-' + event.id, label: event.title + ' · 施工范围',
      kind: event.event_status === 'active' || event.event_status === 'closing' ? 'zone' as const : 'zone-muted' as const,
      geometry: { type: 'LineString' as const, coordinates },
    }] : []
  })
}

export function endpoints(points: readonly Coordinate[]): Marker[] {
  if (!points.length) return []
  return [points[0]!, ...(points.length > 1 ? [points.at(-1)!] : [])].map((position, index) => ({
    id: index, kind: 'zone_end', position, label: index ? '施工终点' : '施工起点', status: '按行驶方向标注',
  }))
}

export function meters(a: Coordinate, b: Coordinate) {
  const r = Math.PI / 180
  const h = Math.sin((b[1]-a[1])*r/2)**2 + Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin((b[0]-a[0])*r/2)**2
  return 12742017.6 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))))
}
export function lengthOf(points: readonly Coordinate[]) {
  return points.reduce((sum,p,i) => sum + (i ? meters(points[i-1]!, p) : 0), 0)
}
export function distanceText(m: number) {
  return m < 1000 ? Math.round(m) + ' 米' : (m/1000).toFixed(2) + ' 公里'
}

export function eligible(e: RoadEvent) {
  return ['active','closing'].includes(e.event_status) && zonePoints(e.geometry).length >= 2
}

// Extrapolate only the first/last segment for a synthetic approach and exit.
// No snapping, navigation, lane inference or device commands.
function extend(a: Coordinate, b: Coordinate, distance: number): Coordinate {
  const r = Math.PI / 180, t = distance / 6371008.8
  const [x, y] = [a[0]*r, a[1]*r], dy = b[1]*r, dx = b[0]*r - x
  const heading = Math.atan2(Math.sin(dx)*Math.cos(dy), Math.cos(y)*Math.sin(dy)-Math.sin(y)*Math.cos(dy)*Math.cos(dx))
  const lat = Math.asin(Math.sin(y)*Math.cos(t) + Math.cos(y)*Math.sin(t)*Math.cos(heading))
  const lng = x + Math.atan2(Math.sin(heading)*Math.sin(t)*Math.cos(y), Math.cos(t)-Math.sin(y)*Math.sin(lat))
  return [(lng/r+540)%360-180, lat/r]
}
export function drivePath(points: readonly Coordinate[], reverse: boolean, approach: number) {
  if (points.length < 2) return []
  const line = reverse ? [...points].reverse() : [...points]
  return [extend(line[0]!,line[1]!,-approach), ...line, extend(line.at(-1)!,line.at(-2)!,-100)]
}
export function atDistance(path: readonly Coordinate[], travelled: number): Coordinate {
  let remaining = Math.max(0,travelled)
  for (let i=1;i<path.length;i++) {
    const a=path[i-1]!, b=path[i]!, d=meters(a,b)
    if (d>0 && remaining<=d) {
      const t=remaining/d
      return [(a[0]+((b[0]-a[0]+540)%360-180)*t+540)%360-180, a[1]+(b[1]-a[1])*t]
    }
    remaining -= d
  }
  return path.at(-1)!
}
export function drivePhase(reverse: boolean, remaining: number, zoneLength: number, threshold: number) {
  if (reverse) return 'opposite'
  if (remaining > threshold) return 'approach'
  if (remaining > 0) return 'warning'
  return remaining >= -zoneLength ? 'inside' : 'past'
}
