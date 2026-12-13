import { useEffect, useRef } from "react";

const modifiers = {
    ShiftLeft: "shift",
    ShiftRight: "right shift",
    ControlLeft: "control",
    ControlRight: "right control",
    AltLeft: "option",
    AltRight: "right option",
    MetaLeft: "command",
    MetaRight: "right command",
};

const named = {
    Space: "space",
    Tab: "tab",
    Enter: "↵",
    NumpadEnter: "numpad ↵",
    NumpadDecimal: "numpad .",
    NumpadMultiply: "numpad *",
    NumpadAdd: "numpad +",
    NumpadSubtract: "numpad -",
    NumpadDivide: "numpad /",
    NumpadEqual: "numpad =",
    NumLock: "num lock",
    Home: "home",
    End: "end",
    PageUp: "page up",
    PageDown: "page down",
    Delete: "forward delete",
    Insert: "insert",
    CapsLock: "caps lock",
    ArrowLeft: "left",
    ArrowRight: "right",
    ArrowUp: "up",
    ArrowDown: "down",
    Minus: "-",
    Equal: "=",
    BracketLeft: "[",
    BracketRight: "]",
    Backslash: "\\",
    Semicolon: ";",
    Quote: "'",
    Comma: ",",
    Period: ".",
    Slash: "/",
    Backquote: "`",
};

const mouseButtons = { 1: "middle mouse", 3: "mouse 4", 4: "mouse 5" };

const keyName = (code) => {
    if (named[code]) return named[code];
    const letter = /^Key([A-Z])$/.exec(code);
    if (letter) return letter[1].toLowerCase();
    const digit = /^Digit(\d)$/.exec(code);
    if (digit) return digit[1];
    const pad = /^Numpad(\d)$/.exec(code);
    if (pad) return `numpad ${pad[1]}`;
    const fn = /^F(\d{1,2})$/.exec(code);
    if (fn && Number(fn[1]) >= 1 && Number(fn[1]) <= 20) return `f${fn[1]}`;
    return null;
};

export const bindLabel = (value) => (typeof value === "string" && value.trim() ? value.toLowerCase() : "none");

export function BindPicker({ value, capturing, conflict = false, onStart, onCommit, onCancel }) {
    const held = useRef([]);
    const done = useRef(false);
    const commitRef = useRef(onCommit);
    const cancelRef = useRef(onCancel);
    commitRef.current = onCommit;
    cancelRef.current = onCancel;

    useEffect(() => {
        if (!capturing) return;
        held.current = [];
        done.current = false;
        const finish = (next) => {
            if (done.current) return;
            done.current = true;
            commitRef.current(next);
        };
        const onMouseDown = (event) => {
            const name = mouseButtons[event.button];
            if (!name) return;
            event.preventDefault();
            finish([...held.current, name].join("+"));
        };
        const onContextMenu = (event) => {
            event.preventDefault();
            event.stopPropagation();
            finish([...held.current, "right mouse"].join("+"));
        };
        const onOutside = () => {
            if (!done.current) {
                done.current = true;
                cancelRef.current();
            }
        };
        const onPointerDown = (event) => {
            if (event.button === 0 && !event.target.closest?.("[data-bind-pill]")) onOutside();
        };
        document.addEventListener("mousedown", onMouseDown, true);
        document.addEventListener("contextmenu", onContextMenu, true);
        document.addEventListener("pointerdown", onPointerDown, true);
        document.addEventListener("noxium-outside-click", onOutside);
        return () => {
            document.removeEventListener("mousedown", onMouseDown, true);
            document.removeEventListener("contextmenu", onContextMenu, true);
            document.removeEventListener("pointerdown", onPointerDown, true);
            document.removeEventListener("noxium-outside-click", onOutside);
        };
    }, [capturing]);

    const onKeyDown = (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat || done.current) return;
        if (event.code === "Escape") {
            done.current = true;
            onCancel();
            return;
        }
        const modifier = modifiers[event.code];
        if (modifier) {
            if (!held.current.includes(modifier)) held.current.push(modifier);
            return;
        }
        if (event.code === "Backspace" && held.current.length === 0) {
            done.current = true;
            onCommit(-1);
            return;
        }
        const key = keyName(event.code);
        if (!key) return;
        done.current = true;
        onCommit([...held.current, key].join("+"));
    };

    const onKeyUp = (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (done.current || !modifiers[event.code] || held.current.length === 0) return;
        done.current = true;
        onCommit(held.current.join("+"));
    };

    return (
        <div data-bind-pill className="relative shrink-0">
            <button
                type="button"
                onClick={() => (capturing ? onCancel() : onStart())}
                className={`flex h-5 max-w-28 cursor-pointer items-center rounded-md border-2 bg-toolbar px-1.5 text-[10px] leading-none whitespace-nowrap transition-colors duration-175 ease-slow ${
                    conflict
                        ? "border-red-400/50 text-red-400"
                        : capturing
                          ? "border-hover text-text-white"
                          : "border-stroke text-text-white/60 hover:border-hover hover:text-text-white"
                }`}
            >
                <span className="truncate">{capturing ? "press a key..." : bindLabel(value)}</span>
            </button>
            {capturing && (
                <input
                    autoFocus
                    readOnly
                    onKeyDown={onKeyDown}
                    onKeyUp={onKeyUp}
                    onBlur={() => {
                        if (!done.current) {
                            done.current = true;
                            onCancel();
                        }
                    }}
                    className="pointer-events-none absolute inset-0 size-full opacity-0"
                />
            )}
        </div>
    );
}
