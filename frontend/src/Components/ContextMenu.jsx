import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const edgePadding = 8;
const leaveDuration = 150;

export function ContextMenu({ menu, onClose }) {
    const ref = useRef(null);
    const [position, setPosition] = useState(null);
    const [shown, setShown] = useState(false);
    const [closing, setClosing] = useState(false);
    const closeTimer = useRef(0);

    const close = () => {
        if (closing) return;
        setClosing(true);
        setShown(false);
        closeTimer.current = setTimeout(onClose, leaveDuration);
    };
    const latestClose = useRef(close);
    latestClose.current = close;

    useEffect(() => () => clearTimeout(closeTimer.current), []);

    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        const { width, height } = element.getBoundingClientRect();
        setPosition({
            left: Math.max(edgePadding, Math.min(menu.x, window.innerWidth - width - edgePadding)),
            top: Math.max(edgePadding, Math.min(menu.y, window.innerHeight - height - edgePadding)),
        });
    }, [menu]);

    useEffect(() => {
        if (!position) return;
        const frame = requestAnimationFrame(() => setShown(true));
        return () => cancelAnimationFrame(frame);
    }, [position]);

    useEffect(() => {
        const dismiss = () => latestClose.current();
        const onPointerDown = (event) => {
            if (ref.current?.contains(event.target)) return;
            dismiss();
        };
        const onKeyDown = (event) => {
            if (event.key === "Escape") dismiss();
        };
        document.addEventListener("pointerdown", onPointerDown, true);
        document.addEventListener("noxium-outside-click", dismiss);
        document.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("resize", dismiss);
        window.addEventListener("blur", dismiss);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown, true);
            document.removeEventListener("noxium-outside-click", dismiss);
            document.removeEventListener("keydown", onKeyDown, true);
            window.removeEventListener("resize", dismiss);
            window.removeEventListener("blur", dismiss);
        };
    }, []);

    return createPortal(
        <div
            ref={ref}
            data-solid
            onContextMenu={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            className={`fixed z-50 flex min-w-32 origin-top-left flex-col gap-0.5 rounded-lg border-2 border-stroke bg-toolbar p-1 shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition-[opacity,scale,filter] duration-150 ease-slow ${
                shown ? "scale-100 opacity-100 blur-none" : "scale-95 opacity-0 blur-[2px]"
            } ${closing ? "pointer-events-none" : ""}`}
            style={{ left: position?.left ?? menu.x, top: position?.top ?? menu.y, visibility: position ? "visible" : "hidden" }}
        >
            {menu.items.map((item) => (
                <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                        item.onSelect();
                        close();
                    }}
                    className="flex h-6 cursor-pointer items-center rounded-sm px-2 text-left text-xs whitespace-nowrap text-text-white/80 transition-colors duration-175 ease-slow hover:bg-hover hover:text-text-white"
                >
                    {item.label}
                </button>
            ))}
        </div>,
        document.body,
    );
}
