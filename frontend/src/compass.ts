import { useEffect, useRef, useState } from 'react'
import { IS_IOS } from './app'

// Where the top of the screen points, in degrees from the true north. Phones tell it from the magnetic north: the
// difference between the two at the place is added.
type IosEvent = DeviceOrientationEvent & { webkitCompassHeading?: number }
type Asks = { requestPermission?: () => Promise<'granted' | 'denied'> }
const asks = () => (typeof DeviceOrientationEvent === 'undefined' ? undefined : (DeviceOrientationEvent as unknown as Asks).requestPermission)
const rad = Math.PI / 180

// From the phone's turns about its three axes: the top edge of the screen, laid on the ground
export function headingOf(alpha: number, beta: number, gamma: number, screenAngle: number) {
  const a = alpha * rad, b = beta * rad, g = gamma * rad, t = screenAngle * rad
  const east = Math.sin(t) * (Math.cos(a) * Math.cos(g) - Math.sin(a) * Math.sin(b) * Math.sin(g)) - Math.cos(t) * Math.sin(a) * Math.cos(b)
  const north = Math.sin(t) * (Math.sin(a) * Math.cos(g) + Math.cos(a) * Math.sin(b) * Math.sin(g)) + Math.cos(t) * Math.cos(a) * Math.cos(b)
  return (Math.atan2(east, north) / rad + 360) % 360
}
// the short way from one direction to another, -180 to 180: right of it is more than 0
export const turnTo = (from: number, to: number) => ((to - from + 540) % 360) - 180

export type Compass = 'ask' | 'waiting' | 'on' | 'none'
// tell: called with every reading, without drawing the page again. flat: whether the phone lies flat enough to be trusted
export function useCompass(at: { lat: number; lng: number } | null, tell: (heading: number, flat: boolean) => void) {
  // Some browsers have to be asked. An iPhone says nothing before that; others may tell it all the same, so they are listened to first
  const [state, setState] = useState<Compass>(() => (typeof DeviceOrientationEvent === 'undefined' ? 'none' : asks() && IS_IOS ? 'ask' : 'waiting'))
  const asked = useRef(false)
  const said = useRef(tell), decl = useRef(0)
  useEffect(() => { said.current = tell })
  const lat = at?.lat, lng = at?.lng
  useEffect(() => {
    if (lat === undefined || lng === undefined) return
    let on = true
    import('geomagnetism').then(m => { if (on) decl.current = m.default.model(new Date(), { allowOutOfBoundsModel: true }).point([lat, lng]).decl }).catch(() => {})
    return () => { on = false }
  }, [lat, lng])
  const listens = state !== 'ask' || !IS_IOS // one slow to begin is still heard
  useEffect(() => {
    if (!listens) return
    const hear = (e: Event) => {
      const o = e as IosEvent
      const turned = screen.orientation?.angle ?? 0
      let h: number
      if (typeof o.webkitCompassHeading === 'number' && o.webkitCompassHeading >= 0) h = o.webkitCompassHeading + turned
      else if ((o.absolute || e.type === 'deviceorientationabsolute') && o.alpha !== null && o.beta !== null && o.gamma !== null) h = headingOf(o.alpha, o.beta, o.gamma, turned)
      else return // turns counted from wherever the phone was: no north in them
      setState('on')
      said.current((h + decl.current + 360) % 360, Math.abs(o.beta ?? 0) < 55 && Math.abs(o.gamma ?? 0) < 55)
    }
    const kinds = 'ondeviceorientationabsolute' in window ? ['deviceorientationabsolute'] : ['deviceorientation']
    kinds.forEach(k => addEventListener(k, hear))
    return () => kinds.forEach(k => removeEventListener(k, hear))
  }, [listens])
  useEffect(() => {
    if (state !== 'waiting') return
    const t = setTimeout(() => setState(asks() && !asked.current ? 'ask' : 'none'), 2000)
    return () => clearTimeout(t)
  }, [state])
  // asked for with a press
  const start = () => { asked.current = true; (DeviceOrientationEvent as unknown as Asks).requestPermission?.().then(r => setState(r === 'granted' ? 'waiting' : 'none')).catch(() => setState('none')) }
  return { state, start }
}
