// Space turns the page, or uncovers the next word, even after a click on a button, which keeps the focus. For someone
// who came to the button with Tab it presses that button, as on any page.
let tabbed = false
addEventListener('keydown', (e: KeyboardEvent) => { if (e.key === 'Tab') tabbed = true }, true)
addEventListener('pointerdown', () => { tabbed = false }, true)

export const pressedByKey = (el: Element) => tabbed && !!el.closest('button, select, summary, [role="button"]')
