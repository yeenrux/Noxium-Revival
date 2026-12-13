import { useRef } from "react";

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function useScrub({ value, onScrub, onScrubEnd, per = 1, min = -Infinity, max = Infinity, decimals = 0, threshold = 3 }) {
    const latest = useRef({});
    latest.current = { value, onScrub, onScrubEnd, per, min, max, decimals };
    const state = useRef(null);

    const flush = () => {
        const current = state.current;
        if (!current) return;
        if (current.frame) {
            cancelAnimationFrame(current.frame);
            current.frame = 0;
        }
        if (current.pending === null) return;
        const next = current.pending;
        current.pending = null;
        latest.current.onScrub?.(next);
    };

    const finish = (event, tap) => {
        const current = state.current;
        if (!current || current.id !== event.pointerId) return;
        const target = event.currentTarget;
        target.releasePointerCapture?.(event.pointerId);
        flush();
        state.current = null;
        if (current.active) latest.current.onScrubEnd?.();
        else if (tap) {
            target.focus();
            target.select?.();
        }
    };

    return {
        onPointerDown(event) {
            if (event.button !== 0 || document.activeElement === event.currentTarget) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture?.(event.pointerId);
            const start = Number(latest.current.value);
            state.current = { id: event.pointerId, x: event.clientX, start: Number.isFinite(start) ? start : 0, active: false, frame: 0, pending: null };
        },
        onPointerMove(event) {
            const current = state.current;
            if (!current || current.id !== event.pointerId) return;
            const dx = event.clientX - current.x;
            if (!current.active) {
                if (Math.abs(dx) < threshold) return;
                current.active = true;
                event.currentTarget.blur();
            }
            const { per, min, max, decimals } = latest.current;
            const factor = 10 ** decimals;
            current.pending = clamp(Math.round((current.start + dx * per) * factor) / factor, min, max);
            if (!current.frame) {
                current.frame = requestAnimationFrame(() => {
                    current.frame = 0;
                    flush();
                });
            }
        },
        onPointerUp(event) {
            finish(event, true);
        },
        onPointerCancel(event) {
            finish(event, false);
        },
    };
}
