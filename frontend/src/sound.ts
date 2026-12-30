// Two voices are never heard at once: whatever begins to play or to listen says so here first, and the adhan stops.
let quiet = () => {}
export const onSound = (f: () => void) => { quiet = f }
export const takeSound = () => quiet()
