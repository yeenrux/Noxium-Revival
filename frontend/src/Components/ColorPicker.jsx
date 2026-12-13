import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { DemoPauseContext } from "../utils/demoPause";
import { useScrub } from "../utils/useScrub";
import { Divider } from "./Divider";
import { MiniSwitcher } from "./MiniSwitcher";

const sizes = {
    md: { trigger: "h-7 px-2", swatch: "size-3.5 rounded-[4px]" },
    sm: { trigger: "h-6 px-1.5", swatch: "size-3 rounded-[3px]" },
};

const popoverWidth = 176;
const gradientWidth = 204;

const colorTokenDefs = [
    { label: "text",        token: "--color-text-white" },
    { label: "text-b",      token: "--color-text-black" },
    { label: "stroke",      token: "--color-stroke" },
    { label: "hover",       token: "--color-hover" },
    { label: "divider",     token: "--color-divider" },
    { label: "accent",      token: "--color-accent" },
    { label: "accent-s",    token: "--color-accent-stroke" },
    { label: "btn-s",       token: "--color-button-stroke" },
];

function resolveTokenHex(token) {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
    if (!raw) return null;
    if (/^#[0-9a-fA-F]{3,8}$/.test(raw)) return raw;
    try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = raw;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
        const part = (n) => n.toString(16).padStart(2, "0");
        return a === 255 ? `#${part(r)}${part(g)}${part(b)}` : `#${part(r)}${part(g)}${part(b)}${part(a)}`;
    } catch {
        return null;
    }
}
const popoverHeight = 200;
const alphaExtra = 24;
const gradientExtra = 190;
const menuGap = 4;
const edgePadding = 8;
const leaveDuration = 250;
const hueKnob = 14;
const emitInterval = 48;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const scrollParentOf = (element) => {
    for (let node = element?.parentElement; node && node !== document.body; node = node.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node;
    }
    return null;
};

function parseHex(value, alpha = false) {
    if (typeof value !== "string") return null;
    const raw = value.trim().replace(/^#/, "");
    const lengths = alpha ? [3, 4, 6, 8] : [3, 6];
    if (!/^[0-9a-fA-F]+$/.test(raw) || !lengths.includes(raw.length)) return null;
    const full = (raw.length <= 4
        ? raw
              .split("")
              .map((c) => c + c)
              .join("")
        : raw
    ).toLowerCase();
    return full.length === 8 && full.endsWith("ff") ? `#${full.slice(0, 6)}` : `#${full}`;
}

function hexToRgb(hex) {
    const clean = parseHex(hex, true) ?? "#ffffff";
    const n = Number.parseInt(clean.slice(1, 7), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function rgbToHex(r, g, b) {
    const part = (channel) => clamp(Math.round(channel), 0, 255).toString(16).padStart(2, "0");
    return `#${part(r)}${part(g)}${part(b)}`;
}

function rgbToHsv(r, g, b) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const delta = max - min;
    let h = 0;
    if (delta > 0) {
        if (max === rn) h = 60 * (((gn - bn) / delta) % 6);
        else if (max === gn) h = 60 * ((bn - rn) / delta + 2);
        else h = 60 * ((rn - gn) / delta + 4);
    }
    if (h < 0) h += 360;
    const s = max === 0 ? 0 : (delta / max) * 100;
    const v = max * 100;
    return { h, s, v };
}

function hsvToRgb(h, s, v) {
    const sn = clamp(s, 0, 100) / 100;
    const vn = clamp(v, 0, 100) / 100;
    const c = vn * sn;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = vn - c;
    let rp = 0;
    let gp = 0;
    let bp = 0;
    if (h < 60) [rp, gp, bp] = [c, x, 0];
    else if (h < 120) [rp, gp, bp] = [x, c, 0];
    else if (h < 180) [rp, gp, bp] = [0, c, x];
    else if (h < 240) [rp, gp, bp] = [0, x, c];
    else if (h < 300) [rp, gp, bp] = [x, 0, c];
    else [rp, gp, bp] = [c, 0, x];
    return {
        r: Math.round((rp + m) * 255),
        g: Math.round((gp + m) * 255),
        b: Math.round((bp + m) * 255),
    };
}

function hsvToHex({ h, s, v }) {
    const { r, g, b } = hsvToRgb(h, s, v);
    return rgbToHex(r, g, b);
}

function hexToHsv(hex) {
    const { r, g, b } = hexToRgb(hex);
    return rgbToHsv(r, g, b);
}

function hexToAlpha(hex) {
    const clean = parseHex(hex, true);
    return clean && clean.length === 9 ? Number.parseInt(clean.slice(7, 9), 16) / 255 : 1;
}

function withAlpha(hex, opacity) {
    const byte = Math.round(clamp(opacity, 0, 1) * 255);
    return byte === 255 ? hex : `${hex}${byte.toString(16).padStart(2, "0")}`;
}

const directionAngles = { "to top": 0, "to right": 90, "to bottom": 180, "to left": 270 };

function splitTopLevel(text) {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let index = 0; index < text.length; index++) {
        const char = text[index];
        if (char === "(") depth++;
        else if (char === ")") depth--;
        else if (char === "," && depth === 0) {
            parts.push(text.slice(start, index));
            start = index + 1;
        }
    }
    parts.push(text.slice(start));
    return parts.map((part) => part.trim());
}

function parseGradient(text) {
    if (typeof text !== "string") return null;
    const match = /^\s*linear-gradient\(([\s\S]*)\)\s*$/i.exec(text);
    if (!match) return null;
    const parts = splitTopLevel(match[1]);
    let angle = 180;
    let first = 0;
    const degrees = /^(-?\d*\.?\d+)deg$/i.exec(parts[0]);
    if (degrees) {
        angle = Number(degrees[1]);
        first = 1;
    } else if (/^to\s/i.test(parts[0])) {
        angle = directionAngles[parts[0].toLowerCase().replace(/\s+/g, " ")] ?? 180;
        first = 1;
    }
    const entries = parts.slice(first);
    const stops = entries.map((entry, index) => {
        const stop = /^(#[0-9a-fA-F]{3,8})(?:\s+(-?\d*\.?\d+)%)?$/.exec(entry);
        const color = stop ? parseHex(stop[1], true) : null;
        if (!color) return null;
        const fallback = entries.length > 1 ? (index / (entries.length - 1)) * 100 : 0;
        return { color, pos: stop[2] === undefined ? fallback : Number(stop[2]) };
    });
    if (stops.length < 2 || stops.some((stop) => !stop)) return null;
    return { angle, stops };
}

function fallbackGradient(value) {
    const color = parseHex(value, true) ?? "#ffffff";
    return { angle: 180, stops: [{ color, pos: 0 }, { color: "#000000", pos: 100 }] };
}

const sortedStops = (model) => [...model.stops].sort((a, b) => a.pos - b.pos);

const stopList = (model) => sortedStops(model).map((stop) => `${stop.color} ${Math.round(stop.pos * 10) / 10}%`).join(", ");

function serializeGradient(model) {
    return `linear-gradient(${Math.round(model.angle)}deg, ${stopList(model)})`;
}

function colorAt(model, pos) {
    const stops = sortedStops(model);
    if (pos <= stops[0].pos) return stops[0].color;
    const last = stops[stops.length - 1];
    if (pos >= last.pos) return last.color;
    for (let index = 0; index < stops.length - 1; index++) {
        const from = stops[index];
        const to = stops[index + 1];
        if (pos < from.pos || pos > to.pos) continue;
        const t = to.pos === from.pos ? 0 : (pos - from.pos) / (to.pos - from.pos);
        const a = hexToRgb(from.color);
        const b = hexToRgb(to.color);
        const mix = (x, y) => x + (y - x) * t;
        return withAlpha(rgbToHex(mix(a.r, b.r), mix(a.g, b.g), mix(a.b, b.b)), mix(hexToAlpha(from.color), hexToAlpha(to.color)));
    }
    return last.color;
}

function Swatch({ color, checker = false, className = "" }) {
    const text = String(color);
    const style = /gradient\(/i.test(text) ? { background: text } : { backgroundColor: text };
    return (
        <span className={`relative shrink-0 overflow-hidden ${checker ? "checker" : ""} ${className}`}>
            <span className="absolute inset-0" style={style} />
        </span>
    );
}

const fieldClass = "min-w-0 rounded-md border-2 border-stroke bg-toolbar tabular-nums text-text-white caret-text-white outline-none placeholder:text-text-white/40";

function HexField({ value, alpha = false, onCommit, className = "", swatchClassName = "size-6", inputClassName }) {
    const [draft, setDraft] = useState(null);
    const skip = useRef(false);

    const commit = () => {
        const typed = draft;
        const cancelled = skip.current;
        skip.current = false;
        setDraft(null);
        if (cancelled || typed === null) return;
        const next = parseHex(typed, alpha);
        if (next) onCommit(next);
    };

    return (
        <div className={`flex min-w-0 items-center gap-1.5 ${className}`}>
            <Swatch color={value} checker={alpha} className={`rounded-md border border-stroke ring-1 ring-inset ring-white/15 ${swatchClassName}`} />
            <input
                value={draft ?? value}
                data-select-all
                spellCheck={false}
                autoComplete="off"
                maxLength={alpha ? 9 : 7}
                onClick={(event) => event.currentTarget.select()}
                onFocus={(event) => {
                    setDraft(value);
                    event.currentTarget.select();
                }}
                onChange={(event) => {
                    const next = event.target.value;
                    if (new RegExp(`^#?[0-9a-fA-F]{0,${alpha ? 8 : 6}}$`).test(next)) setDraft(next);
                }}
                onBlur={commit}
                onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === "Enter") event.currentTarget.blur();
                    else if (event.key === "Escape") {
                        skip.current = true;
                        event.currentTarget.blur();
                    }
                }}
                className={`${fieldClass} px-1 text-center ${inputClassName ?? (alpha ? "h-6 w-[5.5rem] text-xs" : "h-6 w-[4.5rem] text-xs")}`}
            />
        </div>
    );
}

function NumberField({ value, onCommit, pattern, maxLength, className = "", scrub }) {
    const [draft, setDraft] = useState(null);
    const skip = useRef(false);
    const handlers = useScrub({ value, ...scrub });

    const commit = () => {
        const typed = draft;
        const cancelled = skip.current;
        skip.current = false;
        setDraft(null);
        if (cancelled || typed === null || typed.trim() === "") return;
        const number = Number(typed);
        if (Number.isFinite(number)) onCommit(number);
    };

    return (
        <input
            {...handlers}
            value={draft ?? String(value)}
            inputMode="numeric"
            data-select-all
            spellCheck={false}
            autoComplete="off"
            maxLength={maxLength}
            onClick={(event) => event.currentTarget.select()}
            onFocus={(event) => {
                setDraft(String(value));
                event.currentTarget.select();
            }}
            onChange={(event) => {
                if (pattern.test(event.target.value)) setDraft(event.target.value);
            }}
            onBlur={commit}
            onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Enter") event.currentTarget.blur();
                else if (event.key === "Escape") {
                    skip.current = true;
                    event.currentTarget.blur();
                }
            }}
            className={`${fieldClass} h-5 cursor-ew-resize touch-none px-1 text-center text-[10px] focus:cursor-text ${className}`}
        />
    );
}

export function ColorPicker({ value = "#ffffff", onChange, onContextMenu, label, size = "md", disabled = false, visible = true, delay = 0, className = "", alpha = false, gradient = false, placement = "auto", renderTrigger }) {
    const s = sizes[size] ?? sizes.md;
    const triggerPop = `origin-center transition-[opacity,scale,filter,border-color,color] duration-250 ease-slow ${
        visible ? "scale-100 opacity-100 blur-none" : "scale-105 opacity-0 blur-[4px]"
    }`;
    const popStyle = { transitionDelay: `${delay}ms` };
    const isGradientMode = gradient;

    const [innerValue, setInnerValue] = useState("#ffffff");
    const [mode, setMode] = useState(() => {
        if (!isGradientMode) return "solid";
        const m = parseGradient(value === undefined ? innerValue : value);
        return m ? "gradient" : "solid";
    });
    const [selectedStop, setSelectedStop] = useState(0);
    const [liveModel, setLiveModel] = useState(null);
    const rawValue = value === undefined ? innerValue : value;
    const parsedModel = mode === "gradient" ? parseGradient(rawValue) ?? fallbackGradient(rawValue) : null;
    const model = mode === "gradient" && liveModel ? liveModel : parsedModel && { ...parsedModel, stops: sortedStops(parsedModel) };
    const activeIndex = model ? clamp(selectedStop, 0, model.stops.length - 1) : 0;
    const colorValue = model ? model.stops[activeIndex]?.color ?? rawValue : rawValue;
    const parsed = parseHex(colorValue, alpha || Boolean(model));
    const hex = parsed ?? "#ffffff";
    const swatchColor = model ? serializeGradient(model) : hex;
    const [hsv, setHsv] = useState(() => parsed ? hexToHsv(parsed) : { h: 0, s: 0, v: 100 });
    const [opacity, setOpacity] = useState(() => parsed ? hexToAlpha(parsed) : 1);

    useEffect(() => {
        if (!parsed) return;
        if (withAlpha(hsvToHex(hsv), opacity) === hex) return;
        setHsv(hexToHsv(hex));
        setOpacity(hexToAlpha(hex));
    }, [hex, parsed]);

    const [open, setOpen] = useState(false);
    const demoPaused = useContext(DemoPauseContext);
    const [mounted, setMounted] = useState(false);
    const [shown, setShown] = useState(false);
    const [pos, setPos] = useState(null);
    const [dragging, setDragging] = useState(null);

    const triggerRef = useRef(null);
    const popoverRef = useRef(null);
    const directionRef = useRef(null);
    const areaRef = useRef(null);
    const hueRef = useRef(null);
    const alphaRef = useRef(null);
    const gradientRef = useRef(null);
    const stopDrag = useRef(null);
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const pendingText = useRef(null);
    const emitTimer = useRef(0);
    const lastEmit = useRef(0);
    const popoverId = useId();

    useEffect(() => () => clearTimeout(emitTimer.current), []);

    const normalizeModel = (nextModel) => ({ ...nextModel, stops: sortedStops(nextModel) });

    const emitModel = (nextModel) => {
        const normalized = normalizeModel(nextModel);
        const text = serializeGradient(normalized);
        if (value === undefined) setInnerValue(text);
        if (text !== rawValue) onChangeRef.current?.(text);
        return normalized;
    };

    const sendPending = () => {
        const text = pendingText.current;
        pendingText.current = null;
        if (text === null) return;
        lastEmit.current = performance.now();
        onChangeRef.current?.(text);
    };

    const emitLive = (nextModel) => {
        const normalized = normalizeModel(nextModel);
        const text = serializeGradient(normalized);
        setLiveModel(normalized);
        if (value === undefined) setInnerValue(text);
        pendingText.current = text;
        const wait = emitInterval - (performance.now() - lastEmit.current);
        if (wait <= 0) sendPending();
        else if (!emitTimer.current) {
            emitTimer.current = setTimeout(() => {
                emitTimer.current = 0;
                sendPending();
            }, wait);
        }
        return normalized;
    };

    const endLive = () => {
        clearTimeout(emitTimer.current);
        emitTimer.current = 0;
        sendPending();
        setLiveModel(null);
    };

    const commitHex = (nextHex) => {
        if (model) {
            emitModel({ ...model, stops: model.stops.map((stop, index) => (index === activeIndex ? { ...stop, color: nextHex } : stop)) });
            return;
        }
        if (value === undefined) setInnerValue(nextHex);
        if (nextHex !== hex) onChange?.(nextHex);
    };

    const applyHsv = (nextHsv) => {
        setHsv(nextHsv);
        commitHex(withAlpha(hsvToHex(nextHsv), opacity));
    };

    const applyAlpha = (nextOpacity) => {
        setOpacity(nextOpacity);
        commitHex(withAlpha(hsvToHex(hsv), nextOpacity));
    };

    const place = () => {
        const rect = triggerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const extra = (alpha ? alphaExtra : 0) + (mode === "gradient" ? gradientExtra : 0);
        const width = mode === "gradient" ? gradientWidth : popoverWidth;
        if (placement === "right") {
            const wantedHeight = popoverRef.current?.offsetHeight || popoverHeight + extra;
            const fitsRight = rect.right + menuGap + width <= window.innerWidth - edgePadding;
            const sideLeft = fitsRight
                ? rect.right + menuGap
                : clamp(rect.left - menuGap - width, edgePadding, window.innerWidth - width - edgePadding);
            const sideTop = clamp(rect.top, edgePadding, Math.max(edgePadding, window.innerHeight - wantedHeight - edgePadding));
            setPos({ up: false, left: sideLeft, top: sideTop, side: fitsRight ? "left" : "right" });
            return;
        }
        const clip = scrollParentOf(triggerRef.current)?.getBoundingClientRect();
        const clipTop = clip ? Math.max(0, clip.top) : 0;
        const clipBottom = clip ? Math.min(window.innerHeight, clip.bottom) : window.innerHeight;
        const height = popoverRef.current?.offsetHeight || popoverHeight + extra;
        if (directionRef.current === null) {
            const below = clipBottom - rect.bottom - menuGap - edgePadding;
            const above = rect.top - clipTop - menuGap - edgePadding;
            directionRef.current = below < height && above > below ? "up" : "down";
        }
        const up = directionRef.current === "up";
        const wanted = up ? rect.top - menuGap - height : rect.bottom + menuGap;
        const top = up ? Math.max(wanted, clipTop + menuGap) : Math.min(wanted, clipBottom - height - menuGap);
        const left = clamp(rect.right - width, edgePadding, window.innerWidth - width - edgePadding);
        setPos({ up, left, top });
    };
    const latestPlace = useRef(place);
    latestPlace.current = place;

    useLayoutEffect(() => {
        if (open) directionRef.current = null;
    }, [open]);

    useLayoutEffect(() => {
        if (open) latestPlace.current();
    }, [open, mounted, mode, model?.stops.length]);

    useEffect(() => {
        if (open) {
            setMounted(true);
            return;
        }
        const timeoutId = setTimeout(() => setMounted(false), leaveDuration);
        return () => clearTimeout(timeoutId);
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
        if (disabled || !visible) setOpen(false);
    }, [disabled, visible]);

    useEffect(() => {
        if (!open || demoPaused) return;
        const close = () => setOpen(false);
        const reposition = () => latestPlace.current();
        const onPointerDown = (event) => {
            if (triggerRef.current?.contains(event.target) || popoverRef.current?.contains(event.target)) return;
            close();
        };
        const onKeyDown = (event) => {
            if (event.key === "Escape" && !popoverRef.current?.contains(document.activeElement)) close();
        };
        window.addEventListener("resize", reposition);
        window.addEventListener("scroll", reposition, true);
        document.addEventListener("pointerdown", onPointerDown, true);
        document.addEventListener("keydown", onKeyDown, true);
        document.addEventListener("noxium-outside-click", close);
        return () => {
            window.removeEventListener("resize", reposition);
            window.removeEventListener("scroll", reposition, true);
            document.removeEventListener("pointerdown", onPointerDown, true);
            document.removeEventListener("keydown", onKeyDown, true);
            document.removeEventListener("noxium-outside-click", close);
        };
    }, [open, demoPaused]);

    const updateAreaAt = (clientX, clientY) => {
        const rect = areaRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return;
        const sNext = clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
        const vNext = clamp((1 - (clientY - rect.top) / rect.height) * 100, 0, 100);
        applyHsv({ ...hsv, s: sNext, v: vNext });
    };

    const updateHueAt = (clientX) => {
        const rect = hueRef.current?.getBoundingClientRect();
        if (!rect) return;
        const usable = rect.width - hueKnob;
        const ratio = usable > 0 ? clamp((clientX - rect.left - hueKnob / 2) / usable, 0, 1) : 0;
        applyHsv({ ...hsv, h: ratio * 360 });
    };

    const updateAlphaAt = (clientX) => {
        const rect = alphaRef.current?.getBoundingClientRect();
        if (!rect) return;
        const usable = rect.width - hueKnob;
        const ratio = usable > 0 ? clamp((clientX - rect.left - hueKnob / 2) / usable, 0, 1) : 0;
        applyAlpha(Math.round(ratio * 100) / 100);
    };

    const stopPositionAt = (clientX) => {
        const rect = gradientRef.current?.getBoundingClientRect();
        if (!rect) return null;
        const usable = rect.width - hueKnob;
        if (usable <= 0) return 0;
        const pos = ((clientX - rect.left - hueKnob / 2) / usable) * 100;
        return Math.round(clamp(pos, 0, 100) * 10) / 10;
    };

    const moveStopAt = (clientX) => {
        const index = stopDrag.current;
        const next = stopPositionAt(clientX);
        if (!model || index === null || next === null || !model.stops[index]) return;
        const target = { ...model.stops[index], pos: next };
        const normalized = emitLive({ ...model, stops: model.stops.map((stop, position) => (position === index ? target : stop)) });
        stopDrag.current = normalized.stops.indexOf(target);
        setSelectedStop(stopDrag.current);
    };

    const addStopAt = (clientX) => {
        const next = stopPositionAt(clientX);
        if (!model || next === null) return;
        const added = { color: colorAt(model, next), pos: next };
        const normalized = emitLive({ ...model, stops: [...model.stops, added] });
        const index = normalized.stops.indexOf(added);
        stopDrag.current = index;
        setSelectedStop(index);
        setDragging("stop");
    };

    const addStopMiddle = () => {
        if (!model) return;
        const points = [0, ...model.stops.map((stop) => stop.pos), 100];
        let from = 0;
        let widest = -1;
        for (let index = 0; index < points.length - 1; index++) {
            const gap = points[index + 1] - points[index];
            if (gap > widest) {
                widest = gap;
                from = points[index];
            }
        }
        const at = Math.round((from + widest / 2) * 10) / 10;
        const added = { color: colorAt(model, at), pos: at };
        const normalized = emitModel({ ...model, stops: [...model.stops, added] });
        setSelectedStop(normalized.stops.indexOf(added));
    };

    const removeStop = (index) => {
        if (!model || model.stops.length <= 2) return;
        setSelectedStop(index < activeIndex ? activeIndex - 1 : index === activeIndex ? Math.max(0, index - 1) : activeIndex);
        emitModel({ ...model, stops: model.stops.filter((_, position) => position !== index) });
    };

    const wrapAngle = (number) => ((Math.round(number) % 360) + 360) % 360;

    const commitAngle = (number) => {
        if (!model) return;
        emitModel({ ...model, angle: wrapAngle(number) });
    };

    const scrubAngle = (number) => {
        if (!model) return;
        emitLive({ ...model, angle: wrapAngle(number) });
    };

    const scrubIndex = useRef(null);

    const scrubStopPos = (index, number) => {
        if (!model) return;
        const current = scrubIndex.current ?? index;
        if (!model.stops[current]) return;
        const target = { ...model.stops[current], pos: clamp(number, 0, 100) };
        const normalized = emitLive({ ...model, stops: model.stops.map((stop, position) => (position === current ? target : stop)) });
        scrubIndex.current = normalized.stops.indexOf(target);
        setSelectedStop(scrubIndex.current);
    };

    const endScrub = () => {
        scrubIndex.current = null;
        endLive();
    };

    const commitStopColor = (index, next) => {
        if (!model) return;
        emitModel({ ...model, stops: model.stops.map((stop, position) => (position === index ? { ...stop, color: next } : stop)) });
    };

    const commitStopPos = (index, number) => {
        if (!model || !model.stops[index]) return;
        const target = { ...model.stops[index], pos: clamp(number, 0, 100) };
        const normalized = emitModel({ ...model, stops: model.stops.map((stop, position) => (position === index ? target : stop)) });
        setSelectedStop(normalized.stops.indexOf(target));
    };

    const latestDrag = useRef({});
    latestDrag.current = { updateAreaAt, updateHueAt, updateAlphaAt, moveStopAt, endLive };

    useEffect(() => {
        if (!dragging) return;
        let frame = 0;
        let last = null;
        const run = () => {
            frame = 0;
            if (!last) return;
            const { clientX, clientY } = last;
            last = null;
            const drag = latestDrag.current;
            if (dragging === "area") drag.updateAreaAt(clientX, clientY);
            else if (dragging === "alpha") drag.updateAlphaAt(clientX);
            else if (dragging === "stop") drag.moveStopAt(clientX);
            else drag.updateHueAt(clientX);
        };
        const move = (event) => {
            last = { clientX: event.clientX, clientY: event.clientY };
            if (!frame) frame = requestAnimationFrame(run);
        };
        const stop = () => {
            cancelAnimationFrame(frame);
            run();
            stopDrag.current = null;
            latestDrag.current.endLive();
            setDragging(null);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", stop);
        window.addEventListener("pointercancel", stop);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", stop);
            window.removeEventListener("pointercancel", stop);
        };
    }, [dragging]);

    const hueColor = `hsl(${Math.round(hsv.h)}, 100%, 50%)`;
    const base = hsvToHex(hsv);

    return (
        <div
            onContextMenu={(event) => {
                if (!onContextMenu) return;
                setOpen(false);
                onContextMenu(event);
            }}
            className={`relative flex w-full min-w-0 items-center gap-2 ${className}`}
        >
            {!renderTrigger && label !== undefined && (
                <span
                    className={`min-w-0 origin-center truncate text-xs text-text-white transition-[opacity,scale,filter] duration-250 ease-slow ${
                        visible ? "scale-100 opacity-100 blur-none" : "scale-105 opacity-0 blur-xs"
                    }`}
                    style={popStyle}
                >
                    {label}
                </span>
            )}
            {renderTrigger ? (
                renderTrigger({ ref: triggerRef, open, hex, swatch: swatchColor, disabled, onClick: () => !disabled && setOpen((current) => !current) })
            ) : (
                <>
                    <span className="min-w-2 flex-1" />
                    <button
                        ref={triggerRef}
                        type="button"
                        disabled={disabled}
                        onClick={() => !disabled && setOpen((current) => !current)}
                        style={popStyle}
                        className={`flex w-fit max-w-full shrink-0 items-center gap-1.5 rounded-md border-2 bg-toolbar text-xs outline-none disabled:cursor-not-allowed disabled:opacity-50 ${triggerPop} ${s.trigger} ${
                            disabled ? "" : "cursor-pointer"
                        } ${open ? "border-stroke text-text-white" : "border-stroke text-text-white/80 hover:border-stroke/60 hover:text-text-white"}`}
                    >
                        <Swatch color={swatchColor} checker={alpha || Boolean(model)} className={`border border-white/20 ${s.swatch}`} />
                        <span className="tabular-nums">{model ? "gradient" : hex}</span>
                    </button>
                </>
            )}
            {mounted &&
                pos &&
                createPortal(
                    <div
                        ref={popoverRef}
                        id={popoverId}
                        data-solid
                        data-color-popover
                        className={`fixed z-50 flex flex-col gap-2 rounded-lg border-2 border-stroke bg-toolbar p-2 shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition-[opacity,scale,filter] duration-250 ease-slow ${
                            pos.side ? (pos.side === "left" ? "origin-left" : "origin-right") : pos.up ? "origin-bottom" : "origin-top"
                        } ${open && shown ? "scale-100 opacity-100 blur-none" : "scale-105 opacity-0 blur-xs"} ${
                            open && !demoPaused ? "" : "pointer-events-none"
                        }`}
                        style={{
                            width: mode === "gradient" ? gradientWidth : popoverWidth,
                            left: pos.left,
                            top: pos.top,
                        }}
                    >
                        {isGradientMode && (
                            <MiniSwitcher
                                options={["solid", "gradient"]}
                                value={mode}
                                onChange={(next) => {
                                    if (next === "solid" && model) {
                                        const first = model.stops[0]?.color ?? hex;
                                        if (value === undefined) setInnerValue(first);
                                        if (first !== rawValue) onChange?.(first);
                                    }
                                    if (next === "gradient" && !model) {
                                        setSelectedStop(0);
                                        emitModel(fallbackGradient(rawValue));
                                    }
                                    setMode(next);
                                }}
                            />
                        )}
                        <div
                            ref={areaRef}
                            onPointerDown={(event) => {
                                if (event.button !== 0) return;
                                event.preventDefault();
                                setDragging("area");
                                updateAreaAt(event.clientX, event.clientY);
                            }}
                            className="relative h-28 w-full cursor-crosshair touch-none overflow-hidden rounded-md border border-stroke select-none"
                            style={{ backgroundColor: hueColor }}
                        >
                            <div
                                className="absolute inset-0"
                                style={{ background: "linear-gradient(to right, #ffffff, transparent)" }}
                            />
                            <div
                                className="absolute inset-0"
                                style={{ background: "linear-gradient(to top, #000000, transparent)" }}
                            />
                            <div
                                className="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.75)]"
                                style={{
                                    left: `${hsv.s}%`,
                                    top: `${100 - hsv.v}%`,
                                    backgroundColor: base,
                                }}
                            />
                        </div>
                        <div
                            ref={hueRef}
                            tabIndex={0}
                            onPointerDown={(event) => {
                                if (event.button !== 0) return;
                                event.preventDefault();
                                setDragging("hue");
                                updateHueAt(event.clientX);
                            }}
                            onKeyDown={(event) => {
                                const step = event.shiftKey ? 15 : 5;
                                if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
                                    event.preventDefault();
                                    applyHsv({ ...hsv, h: (hsv.h - step + 360) % 360 });
                                } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
                                    event.preventDefault();
                                    applyHsv({ ...hsv, h: (hsv.h + step) % 360 });
                                }
                            }}
                            className="relative h-3.5 w-full cursor-pointer touch-none outline-none select-none"
                            style={{ "--h": hsv.h / 360 }}
                        >
                            <div
                                className="absolute inset-x-0 top-1/2 h-2.5 -translate-y-1/2 rounded-full border border-stroke"
                                style={{
                                    background:
                                        "linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)",
                                }}
                            />
                            <div
                                className="pointer-events-none absolute top-1/2 size-3.5 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.75)]"
                                style={{
                                    left: `calc(var(--h) * (100% - ${hueKnob}px))`,
                                    backgroundColor: hueColor,
                                }}
                            />
                        </div>
                        {alpha && (
                            <div
                                ref={alphaRef}
                                tabIndex={0}
                                onPointerDown={(event) => {
                                    if (event.button !== 0) return;
                                    event.preventDefault();
                                    setDragging("alpha");
                                    updateAlphaAt(event.clientX);
                                }}
                                onKeyDown={(event) => {
                                    const step = event.shiftKey ? 0.1 : 0.01;
                                    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
                                        event.preventDefault();
                                        applyAlpha(clamp(Math.round((opacity - step) * 100) / 100, 0, 1));
                                    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
                                        event.preventDefault();
                                        applyAlpha(clamp(Math.round((opacity + step) * 100) / 100, 0, 1));
                                    }
                                }}
                                className="relative h-3.5 w-full cursor-pointer touch-none outline-none select-none"
                                style={{ "--a": opacity }}
                            >
                                <div className="checker absolute inset-x-0 top-1/2 h-2.5 -translate-y-1/2 overflow-hidden rounded-full border border-stroke">
                                    <div className="h-full w-full" style={{ background: `linear-gradient(to right, transparent, ${base})` }} />
                                </div>
                                <div
                                    className="pointer-events-none absolute top-1/2 size-3.5 -translate-y-1/2 overflow-hidden rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.75)]"
                                    style={{ left: `calc(var(--a) * (100% - ${hueKnob}px))` }}
                                >
                                    <span className="checker absolute inset-0" />
                                    <span className="absolute inset-0" style={{ backgroundColor: hex }} />
                                </div>
                            </div>
                        )}
                        {model && (
                            <>
                                <Divider className="w-full" />
                                <div
                                    ref={gradientRef}
                                    onPointerDown={(event) => {
                                        if (event.button !== 0) return;
                                        event.preventDefault();
                                        addStopAt(event.clientX);
                                    }}
                                    className="relative h-4 w-full cursor-copy touch-none select-none"
                                >
                                    <div className="checker absolute inset-x-0 top-1/2 h-3 -translate-y-1/2 overflow-hidden rounded-full border border-stroke">
                                        <div className="h-full w-full" style={{ background: `linear-gradient(to right, ${stopList(model)})` }} />
                                    </div>
                                    {model.stops.map((stop, index) => (
                                        <div
                                            key={index}
                                            onPointerDown={(event) => {
                                                if (event.button !== 0) return;
                                                event.preventDefault();
                                                event.stopPropagation();
                                                stopDrag.current = index;
                                                setSelectedStop(index);
                                                setDragging("stop");
                                            }}
                                            className={`absolute top-1/2 size-4 -translate-y-1/2 cursor-grab overflow-hidden rounded-full border-2 shadow-[0_0_0_1px_rgba(0,0,0,0.75)] ${
                                                index === activeIndex ? "z-10 border-white" : "border-white/50"
                                            }`}
                                            style={{ left: `calc(${stop.pos / 100} * (100% - 16px))` }}
                                        >
                                            <span className="checker absolute inset-0" />
                                            <span className="absolute inset-0" style={{ backgroundColor: stop.color }} />
                                        </div>
                                    ))}
                                </div>
                                <div className="flex flex-col gap-1">
                                    <div className="flex items-center gap-1.5 px-1">
                                        <span className="text-[10px] text-text-white/50">stops</span>
                                        <span className="min-w-2 flex-1" />
                                        <button
                                            type="button"
                                            aria-label="add stop"
                                            onClick={addStopMiddle}
                                            className="cursor-pointer rounded p-0.5 text-text-white/50 transition-colors duration-150 hover:bg-hover hover:text-text-white"
                                        >
                                            <IconPlus strokeWidth={2} className="size-3.5" />
                                        </button>
                                    </div>
                                    <div className={`flex flex-col gap-0.5 ${model.stops.length > 4 ? "max-h-26 overflow-y-auto scrollbar-none [&::-webkit-scrollbar]:hidden" : ""}`}>
                                        {model.stops.map((stop, index) => (
                                            <div
                                                key={index}
                                                onPointerDown={() => setSelectedStop(index)}
                                                onFocus={() => setSelectedStop(index)}
                                                className={`flex items-center justify-between gap-1.5 rounded-md px-1 py-0.5 transition-colors duration-150 ease-out ${
                                                    index === activeIndex ? "bg-stroke" : "hover:bg-hover"
                                                }`}
                                            >
                                                <HexField
                                                    alpha
                                                    value={stop.color}
                                                    onCommit={(next) => commitStopColor(index, next)}
                                                    swatchClassName="size-5"
                                                    inputClassName="h-5 w-16 text-[10px]"
                                                />
                                                <div className="flex items-center gap-0.5">
                                                    <NumberField
                                                        value={Math.round(stop.pos * 10) / 10}
                                                        pattern={/^\d{0,3}\.?\d{0,1}$/}
                                                        maxLength={5}
                                                        onCommit={(next) => commitStopPos(index, next)}
                                                        scrub={{ per: 0.25, min: 0, max: 100, decimals: 1, onScrub: (next) => scrubStopPos(index, next), onScrubEnd: endScrub }}
                                                        className="w-10"
                                                    />
                                                    <span className="text-[10px] text-text-white/40">%</span>
                                                </div>
                                                <button
                                                    type="button"
                                                    aria-label="remove stop"
                                                    disabled={model.stops.length <= 2}
                                                    onClick={() => removeStop(index)}
                                                    className="cursor-pointer rounded p-0.5 text-text-white/50 transition-colors duration-150 hover:bg-hover hover:text-text-white disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent"
                                                >
                                                    <IconTrash strokeWidth={2} className="size-3.5" />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="flex items-center gap-1.5 px-1 pt-0.5">
                                        <span className="text-[10px] text-text-white/50">angle</span>
                                        <NumberField
                                            value={Math.round(model.angle)}
                                            pattern={/^\d{0,3}$/}
                                            maxLength={3}
                                            onCommit={commitAngle}
                                            scrub={{ per: 1, decimals: 0, onScrub: scrubAngle, onScrubEnd: endLive }}
                                            className="w-9"
                                        />
                                        <span className="text-[10px] text-text-white/40">deg</span>
                                    </div>
                                </div>
                            </>
                        )}
                        {!model && (
                            <HexField
                                value={hex}
                                alpha={alpha}
                                onCommit={(next) => {
                                    setHsv(hexToHsv(next));
                                    setOpacity(hexToAlpha(next));
                                    commitHex(next);
                                }}
                            />
                        )}
                    </div>,
                    document.body,
                )}
        </div>
    );
}
