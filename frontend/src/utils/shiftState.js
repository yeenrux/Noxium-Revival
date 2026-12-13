const listeners = new Set();
let held = false;

export const shiftHeld = () => held;

export function setShift(next) {
    if (next === held) return;
    held = next;
    listeners.forEach((listener) => listener(next));
}

export function onShift(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}
