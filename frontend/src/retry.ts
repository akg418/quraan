// How long to wait (ms) before asking again for something that failed `tries` times before: 4 s, 8 s, … a minute at
// most, so a server in trouble isn't asked by every open reader every few seconds. Being back online asks at once.
export const retryDelay = (tries: number) => Math.min(60_000, 4000 * 2 ** tries)
