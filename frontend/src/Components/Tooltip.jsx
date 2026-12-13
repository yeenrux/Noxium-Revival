import { createPortal } from "react-dom";

export function TooltipBubble({ children, className = "", style }) {
    return (
        <div
            className={`whitespace-nowrap text-text-white bg-toolbar border-2 border-stroke px-2 py-1 rounded-xl ${className}`}
            style={style}
        >
            {children}
        </div>
    );
}

export function Tooltip({ text, top, left, leaving = false }) {
    return createPortal(
        <TooltipBubble
            className={`fixed z-50 -translate-y-1/2 pointer-events-none ${leaving ? "tooltip-out" : "tooltip-in"}`}
            style={{ top, left }}
        >
            {text}
        </TooltipBubble>,
        document.body,
    );
}
