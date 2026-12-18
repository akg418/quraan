// Subtle native haptic feedback via the Android WebView bridge (no-op on web and older APKs).

type ScreenBridge = { haptic?: (kind: 'tick' | 'confirm') => void }
const bridge = () => (window as unknown as { QuraanScreen?: ScreenBridge }).QuraanScreen

export const hapticTick = () => {
  try { bridge()?.haptic?.('tick') } catch { /* ignore */ }
}

export const hapticConfirm = () => {
  try { bridge()?.haptic?.('confirm') } catch { /* ignore */ }
}
