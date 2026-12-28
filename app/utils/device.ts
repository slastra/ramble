/** Phones and tablets: focusing a field there opens the on-screen keyboard over the page. */
export const isTouchDevice = () => matchMedia('(pointer: coarse)').matches
