// Runs f once what has just changed is on the screen, for work long enough to hold it up
export const afterPaint = (f: () => void) => { requestAnimationFrame(() => setTimeout(f)) }
