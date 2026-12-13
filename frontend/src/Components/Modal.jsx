import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "./Button";

const leaveDuration = 250;

export function Modal({ open, title, description, children, actions = [], onClose, host = null }) {
    const held = useRef({ title, description, children, actions, onClose, host });
    if (open) held.current = { title, description, children, actions, onClose, host };
    const view = held.current;
    const [mounted, setMounted] = useState(open);
    const [shown, setShown] = useState(false);
    const dialogRef = useRef(null);

    useEffect(() => {
        if (open) {
            setMounted(true);
            return;
        }
        const timer = setTimeout(() => {
            const active = document.activeElement;
            if (dialogRef.current?.contains(active)) active.blur();
            setMounted(false);
        }, leaveDuration);
        return () => clearTimeout(timer);
    }, [open]);

    useEffect(() => {
        if (!open || !mounted) {
            setShown(false);
            return;
        }
        let inner = 0;
        const outer = requestAnimationFrame(() => {
            inner = requestAnimationFrame(() => setShown(true));
        });
        return () => {
            cancelAnimationFrame(outer);
            cancelAnimationFrame(inner);
        };
    }, [open, mounted]);

    useEffect(() => {
        if (!shown) return;
        const field = dialogRef.current?.querySelector("[data-autofocus]");
        field?.focus();
        field?.select?.();
    }, [shown]);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            held.current.onClose?.();
        };
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    }, [open]);

    if (!mounted) return null;

    const visible = open && shown;

    const overlay = (
        <div
            data-solid
            onPointerDown={(event) => {
                if (event.target === event.currentTarget) view.onClose?.();
            }}
            className={`${view.host ? "absolute" : "fixed"} inset-0 z-60 grid place-items-center bg-black/20 p-4 transition-opacity duration-250 ease-slow ${
                visible ? "opacity-100" : "opacity-0"
            } ${open ? "" : "pointer-events-none"}`}
        >
            <div
                ref={dialogRef}
                className={`flex w-80 max-w-full origin-center select-none flex-col gap-3 rounded-2xl border-3 border-stroke bg-toolbar p-4 shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition-[opacity,scale,filter] duration-250 ease-slow ${
                    visible ? "scale-100 opacity-100 blur-none" : "scale-105 opacity-0 blur-xs"
                }`}
            >
                <div className="flex flex-col gap-1">
                    <span className="text-sm font-medium text-text-white">{view.title}</span>
                    {view.description && <span className="text-xs text-text-white/60">{view.description}</span>}
                </div>
                {view.children}
                {view.actions.length > 0 && (
                    <div className="flex justify-end gap-2 pt-1">
                        {view.actions.map((action) => (
                            <Button
                                key={action.label}
                                disabled={action.disabled}
                                onClick={action.onClick}
                                variant={action.variant}
                            >
                                {action.label}
                            </Button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );

    return view.host ? createPortal(overlay, view.host) : overlay;
}
