import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { apiDefaultTargets, features, formatFeatureText } from "../utils/features";
import { centerInScroller, revealEnd } from "../utils/smoothScroll";
import { onBeforeLayoutChange, setTabLayout, useTabColumns } from "../utils/layoutStore";
import { usePlayers } from "../utils/usePlayers";
import { onShift, shiftHeld } from "../utils/shiftState";
import { bindUsers, conflictsWith, labelList } from "../utils/binds";
import { BindPicker, bindLabel } from "./BindPicker";
import { Button } from "./Button";
import { ColorPicker } from "./ColorPicker";
import { ComponentGallery } from "./ComponentGallery";
import { ContextMenu } from "./ContextMenu";
import { Divider } from "./Divider";
import { Dropdown } from "./Dropdown";
import { PlayerList } from "./PlayerList";
import { Slider } from "./Slider";
import { Switch } from "./Switch";
import { TextField } from "./TextField";
import { IconAbc, IconArrowsHorizontal, IconArrowsMaximize, IconArrowsVertical, IconBorderCorners, IconBoxPadding, IconPlus, IconRestore, IconSearch, IconTrash, IconX } from "@tabler/icons-react";
import { useScrub } from "../utils/useScrub";
import { MiniSwitcher } from "./MiniSwitcher";
import { DemoPauseContext } from "../utils/demoPause";
import { ComponentDemo, componentVariants } from "./ComponentDemo";

const labelClass = "text-xs text-text-white";
const mutedClass = "text-xs text-text-white/60";

const minColumnWidth = 140;
const columnGap = 12;
const dividerWidth = 1.6;
const bodyPaddingX = 20;
const fill = "minmax(0,1fr)";
const fadeHeight = 44;
const fadeDuration = 300;
const fadeWidth = 32;

const focusDelay = 340;

function flashElement(element) {
    element.classList.remove("feature-flash");
    void element.offsetWidth;
    element.classList.add("feature-flash");
    const done = (event) => {
        if (event.animationName !== "feature-flash") return;
        element.classList.remove("feature-flash");
        element.removeEventListener("animationend", done);
    };
    element.addEventListener("animationend", done);
}

function useWidth(ref) {
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        const measure = () => setWidth(element.clientWidth);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref]);
    return width;
}

function usePresence(active, exitMs) {
    const [mounted, setMounted] = useState(active);
    useEffect(() => {
        if (active) {
            setMounted(true);
            return;
        }
        const timer = setTimeout(() => setMounted(false), exitMs);
        return () => clearTimeout(timer);
    }, [active, exitMs]);
    return { mounted: active || mounted, leaving: !active };
}

function useSwitchCount(value) {
    const [state, setState] = useState({ value, count: 0 });
    if (state.value === value) return state.count;
    const next = { value, count: state.count + 1 };
    setState(next);
    return next.count;
}

function SwitchBody({ enabled, swapKey, fill: fillHeight, children }) {
    const swaps = useSwitchCount(enabled ? swapKey : undefined);
    if (!enabled) return <>{children}</>;
    return (
        <div key={swapKey} className={`flex flex-col gap-2.5 ${fillHeight ? "min-h-0 flex-1" : ""} ${swaps ? "tab-layout-in" : ""}`}>
            {children}
        </div>
    );
}

function useScrollFade(ref, active, axis = "x") {
    useEffect(() => {
        const element = ref.current;
        if (!active || !element) return;

        const vertical = axis === "y";
        const names = vertical ? ["--fade-top", "--fade-bottom"] : ["--fade-left", "--fade-right"];
        const edge = vertical ? 24 : fadeWidth;

        const sizes = { left: 0, right: 0 };
        const targets = { left: 0, right: 0 };
        const motion = { left: null, right: null };
        let frame = 0;

        const apply = () => {
            element.style.setProperty(names[0], `${sizes.left}px`);
            element.style.setProperty(names[1], `${sizes.right}px`);
        };
        const tick = (now) => {
            let moving = false;
            for (const side of ["left", "right"]) {
                const move = motion[side];
                if (!move) continue;
                const t = Math.min(1, (now - move.started) / fadeDuration);
                sizes[side] = move.from + (move.to - move.from) * (1 - Math.pow(1 - t, 3));
                if (t < 1) moving = true;
                else motion[side] = null;
            }
            apply();
            frame = moving ? requestAnimationFrame(tick) : 0;
        };
        const setTarget = (side, to) => {
            if (targets[side] === to) return;
            targets[side] = to;
            motion[side] = { from: sizes[side], to, started: performance.now() };
            if (!frame) frame = requestAnimationFrame(tick);
        };
        const update = () => {
            const max = vertical ? element.scrollHeight - element.clientHeight : element.scrollWidth - element.clientWidth;
            const position = vertical ? element.scrollTop : element.scrollLeft;
            setTarget("left", max > 1 && position > 1 ? edge : 0);
            setTarget("right", max > 1 && position < max - 1 ? edge : 0);
        };

        update();
        element.addEventListener("scroll", update, { passive: true });
        const observer = new ResizeObserver(update);
        observer.observe(element);
        for (const child of element.children) observer.observe(child);
        const mutations = new MutationObserver(() => {
            for (const child of element.children) observer.observe(child);
            update();
        });
        mutations.observe(element, { childList: true, subtree: true });
        return () => {
            cancelAnimationFrame(frame);
            element.removeEventListener("scroll", update);
            observer.disconnect();
            mutations.disconnect();
        };
    }, [ref, active, axis]);
}

function columnCountFor(width, wanted) {
    if (!width) return wanted;
    const gaps = 2 * columnGap + dividerWidth;
    const fits = Math.floor((width - bodyPaddingX + gaps) / (minColumnWidth + gaps));
    return Math.max(1, Math.min(wanted, fits));
}

function regroup(columns, count) {
    if (count >= columns.length) return columns;
    const groups = Array.from({ length: count }, () => []);
    columns.forEach((column, index) => groups[Math.floor((index * count) / columns.length)].push(...column));
    return groups;
}

function SubSwitches({ open, children }) {
    const ref = useRef(null);
    const wasOpen = useRef(open);
    const undo = useRef(null);

    useEffect(() => {
        if (open === wasOpen.current) return;
        wasOpen.current = open;
        if (open) {
            undo.current = revealEnd(ref.current.closest("[data-group]") ?? ref.current);
        } else {
            undo.current?.();
            undo.current = null;
        }
    }, [open]);

    return (
        <div
            ref={ref}
            inert={!open}
            aria-hidden={!open}
            className={`grid transition-[grid-template-rows] duration-300 ease-slow ${
                open ? "grid-rows-[1fr]" : "pointer-events-none grid-rows-[0fr]"
            }`}
        >
            <div className="min-h-0 overflow-hidden">{children}</div>
        </div>
    );
}

const staggerStart = 60;
const staggerIn = 45;
const staggerOut = 20;

const staggerDelay = (open, index, count) => (open ? staggerStart + index * staggerIn : (count - 1 - index) * staggerOut);

function Staggered({ open, index, count, bare = false, featureId, children }) {
    if (bare) {
        return (
            <div data-feature={featureId} className="feature-target min-w-0">
                {children}
            </div>
        );
    }
    return (
        <div
            data-feature={featureId}
            className={`feature-target min-w-0 origin-center transition-[opacity,scale,filter] duration-250 ease-slow ${
                open ? "scale-100 opacity-100 blur-none" : "scale-105 opacity-0 blur-xs"
            }`}
            style={{ transitionDelay: `${staggerDelay(open, index, count)}ms` }}
        >
            {children}
        </div>
    );
}

function PlayerDropdown({ value, onChange, visible, delay }) {
    const players = usePlayers(visible);

    const entries = value && !players.some((player) => player.username === value) ? [{ username: value, headshot: "" }, ...players] : players;
    const options = [{ value: "", label: "none" }, ...entries.map((player) => ({ value: player.username, label: player.username, image: player.headshot }))];

    return <Dropdown size="sm" fullWidth options={options} value={value} onChange={onChange} visible={visible} delay={delay} />;
}

function SwitchSection({ section: base, read, write, flag, ctx }) {
    const swapped = Boolean(base.altWhen && flag(base.altWhen));
    const pick = (item) => ({ ...(swapped && item.alt ? { ...item, ...item.alt } : item), baseId: item.id });
    const section = pick(base);
    const matches = (condition) => {
        const value = read({ id: condition.id, kind: "dropdown", value: condition.fallback });
        return value === condition.value || (condition.id === "espStyle" && condition.value === "2D_Box" && (value === "2D_Camera" || value === "3D_Box"));
    };
    const shown = (item) => !item.showWhen || (Array.isArray(item.showWhen) ? item.showWhen.every(matches) : matches(item.showWhen));
    const children = base.children?.map(pick).filter(shown);
    const on = read(section);
    const group = [].concat(section.api ?? [])[0];
    const hasBind = group !== undefined && ctx.binds[group] !== undefined;
    const picking = hasBind && ctx.capturing === group;
    const users = hasBind && (ctx.editing || picking) ? bindUsers(group, ctx.binds[group], ctx.binds) : [];
    const hardUsers = users.filter((other) => conflictsWith(group, other));
    const showBind = hasBind && (ctx.editing || picking);
    const bindPresence = usePresence(showBind, 340);
    const heldConflict = useRef(false);
    if (showBind) heldConflict.current = users.length > 0;
    const note = users.length
        ? hardUsers.length
            ? `you cannot use the same bind for ${section.label} and ${labelList(hardUsers)} because they are conflicting features.`
            : `${bindLabel(ctx.binds[group])} is currently used by ${labelList(users)}. you can still add this bind, but it may cause issues.`
        : null;
    const heldNote = useRef(note);
    if (note) heldNote.current = note;
    const notePresence = usePresence(Boolean(note), 320);
    return (
        <div className="flex shrink-0 flex-col">
            <div className="flex min-w-0 items-center gap-2">
                <div
                    data-feature={base.id}
                    className="feature-target w-fit min-w-0 max-w-full"
                    onContextMenu={(event) =>
                        ctx.openToggleMenu(event, {
                            on,
                            group,
                            hasBind,
                            toggle: () => write(section, !on),
                            resetTargets: apiDefaultTargets(base),
                        })
                    }
                >
                    <Switch label={section.label} checked={on} onChange={(next) => write(section, next)} />
                </div>
                {bindPresence.mounted && (
                    <>
                        <span className="min-w-0 flex-1" />
                        <div className={`shrink-0 ${bindPresence.leaving ? "bind-out pointer-events-none" : "bind-in"}`}>
                            <BindPicker
                                value={ctx.binds[group]}
                                capturing={picking}
                                conflict={showBind ? users.length > 0 : heldConflict.current}
                                onStart={() => ctx.startCapture(group)}
                                onCommit={(next) => ctx.commitBind(group, next)}
                                onCancel={ctx.cancelCapture}
                            />
                        </div>
                    </>
                )}
            </div>
            {notePresence.mounted && (
                <div className={`grid grid-rows-[1fr] ${notePresence.leaving ? "note-out" : "note-in"}`}>
                    <div className="min-h-0 overflow-hidden">
                        <p className="pt-1 text-[10px] leading-snug text-red-400">{note ?? heldNote.current}</p>
                    </div>
                </div>
            )}
            {section.children && (
                <SubSwitches open={on}>
                    <div className="flex gap-2.5 pl-1.5 pr-2.5 pt-1.5">
                        <div className="shrink-0 self-stretch bg-divider" style={{ width: "var(--divider-height)" }} />
                        <div className="flex min-w-0 flex-1 flex-col gap-2.5 py-1">
                            {children.map((child, index) => (
                                <Staggered key={child.baseId} featureId={child.baseId} open={on} index={index} count={section.children.length} bare={child.kind === "dropdown" || child.kind === "text" || child.kind === "number" || child.kind === "list" || child.kind === "color"}>
                                    {child.kind === "slider" ? (
                                        <Slider
                                            size="sm"
                                            label={child.label}
                                            min={child.min}
                                            max={child.max}
                                            step={child.step}
                                            unit={child.unit}
                                            value={read(child)}
                                            onChange={(next) => write(child, next)}
                                        />
                                    ) : child.kind === "dropdown" && child.options === "players" ? (
                                        <PlayerDropdown
                                            value={read(child)}
                                            onChange={(next) => write(child, next)}
                                            visible={on}
                                            delay={staggerDelay(on, index, section.children.length)}
                                        />
                                    ) : child.kind === "dropdown" ? (
                                        <Dropdown
                                            size="sm"
                                            label={child.label}
                                            options={child.options}
                                            value={read(child)}
                                            onChange={(next) => write(child, next)}
                                            visible={on}
                                            delay={staggerDelay(on, index, section.children.length)}
                                        />
                                    ) : child.kind === "text" || child.kind === "number" ? (
                                        <TextField
                                            size="sm"
                                            label={child.label}
                                            placeholder={child.placeholder}
                                            value={read(child)}
                                            onChange={(next) => write(child, next)}
                                            visible={on}
                                            delay={staggerDelay(on, index, section.children.length)}
                                            type={child.kind === "number" ? "number" : "text"}
                                            min={child.min}
                                            max={child.max}
                                            step={child.step}
                                        />
                                    ) : child.kind === "list" ? (
                                        <PlayerList
                                            label={child.label}
                                            value={read(child)}
                                            onChange={(next) => write(child, next)}
                                            visible={on}
                                            delay={staggerDelay(on, index, section.children.length)}
                                        />
                                    ) : child.kind === "color" ? (
                                        <ColorPicker
                                            size="sm"
                                            alpha={child.alpha}
                                            gradient={!child.noGradient}
                                            label={child.label}
                                            value={read(child)}
                                            onChange={(next) => write(child, next)}
                                            onContextMenu={(event) => ctx.openResetMenu(event, child)}
                                            visible={on}
                                            delay={staggerDelay(on, index, section.children.length)}
                                        />
                                    ) : (
                                        <div
                                            className="w-fit max-w-full"
                                            onContextMenu={(event) =>
                                                ctx.openToggleMenu(event, {
                                                    on: Boolean(read(child)),
                                                    group: undefined,
                                                    hasBind: false,
                                                    toggle: () => write(child, !read(child)),
                                                    resetTargets: apiDefaultTargets(child),
                                                })
                                            }
                                        >
                                            <Switch size="sm" label={child.label} checked={read(child)} onChange={(next) => write(child, next)} />
                                        </div>
                                    )}
                                </Staggered>
                            ))}
                        </div>
                    </div>
                </SubSwitches>
            )}
        </div>
    );
}

function ActionSection({ section, onAction }) {
    return (
        <Button variant={section.kind === "action-secondary" ? "secondary" : "primary"} className={`self-start ${section.square ? "size-7 p-0!" : "w-fit max-w-full"} ${section.className ?? ""}`} onClick={() => onAction?.(section.id)}>
            {section.icon === "plus" ? <IconPlus strokeWidth={2} className="size-3.5" /> : section.label}
        </Button>
    );
}

function ConfigDropdown({ label, value, onChange }) {
    const [names, setNames] = useState(null);

    useEffect(() => {
        let stopped = false;
        const refresh = () => {
            invoke("saved_config_names")
                .then((list) => {
                    if (!stopped) setNames(list);
                })
                .catch(() => {
                    if (!stopped) setNames([]);
                });
        };
        refresh();
        window.addEventListener("noxium-saved-configs", refresh);
        window.addEventListener("focus", refresh);
        return () => {
            stopped = true;
            window.removeEventListener("noxium-saved-configs", refresh);
            window.removeEventListener("focus", refresh);
        };
    }, []);

    useEffect(() => {
        if (names && value !== "none" && !names.includes(value)) onChange("none");
    }, [names, value]);

    const options = [{ value: "none", label: "none" }, ...(names ?? []).map((name) => ({ value: name, label: name }))];
    return <Dropdown label={label} options={options} value={value} onChange={onChange} />;
}

function DropdownSection({ section, read, write }) {
    if (section.options === "configs") {
        return <ConfigDropdown label={section.label} value={read(section)} onChange={(next) => write(section, next)} />;
    }
    return <Dropdown label={section.label} options={section.options} value={read(section)} onChange={(next) => write(section, next)} />;
}

function TextSection({ section, read, write }) {
    return <TextField label={section.label} placeholder={section.placeholder} value={read(section)} onChange={(next) => write(section, next)} />;
}

function ListSection({ section, read, write }) {
    return <PlayerList label={section.label} value={read(section)} onChange={(next) => write(section, next)} />;
}

function ColorSection({ section, read, write, ctx }) {
    return (
        <ColorPicker
            alpha={section.alpha}
            label={section.label}
            value={read(section)}
            onChange={(next) => write(section, next)}
            onContextMenu={(event) => ctx.openResetMenu(event, section)}
        />
    );
}

function InfoSection({ section }) {
    return (
        <div className="flex shrink-0 flex-col gap-0.5">
            <span className={`${mutedClass} whitespace-pre-wrap`}>{formatFeatureText(section.label)}</span>
            <span className={`${labelClass} whitespace-pre-wrap truncate`}>{formatFeatureText(section.value)}</span>
        </div>
    );
}

function AreaSection({ section }) {
    return (
        <div className="flex min-h-10 flex-1 flex-col gap-1.5">
            <span className={labelClass}>{section.label}</span>
            <div className="min-h-0 flex-1 text-xs text-text-white/40">{section.empty}</div>
        </div>
    );
}

function PlaceholderSection({ section }) {
    const [title, ...rest] = formatFeatureText(section.label).split("\n");
    return (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-0.5 px-2 text-center">
            <span className={labelClass}>{title}</span>
            {rest.length > 0 && <span className="whitespace-pre-line text-[10px] leading-snug text-text-white/60">{rest.join("\n")}</span>}
        </div>
    );
}

function PreviewSection({ section, ctx }) {
    if (!ctx?.preview) return <PlaceholderSection section={section} />;
    return <div className="flex min-h-0 flex-1">{ctx.preview}</div>;
}

const inspectPadding = 4;

function DemoStage({ id, variant, onSelectElement }) {
    const ref = useRef(null);
    const demoRef = useRef(null);
    const boxRef = useRef(null);
    const selectedBoxRef = useRef(null);
    const onSelectRef = useRef(onSelectElement);
    onSelectRef.current = onSelectElement;
    const [pausedState, setPausedState] = useState(false);

    useEffect(() => {
        const root = ref.current;
        const demo = demoRef.current;
        const box = boxRef.current;
        const selectedBox = selectedBoxRef.current;
        if (!root || !demo || !box || !selectedBox) return;
        let hovered = null;
        let marked = null;
        let selected = null;
        let paused = false;
        let frozenEls = [];

        const positionBox = (el, target) => {
            if (!target || !root.contains(target)) {
                el.style.opacity = "0";
                return;
            }
            const rect = target.getBoundingClientRect();
            const base = root.getBoundingClientRect();
            el.style.left = `${rect.left - base.left - inspectPadding}px`;
            el.style.top = `${rect.top - base.top - inspectPadding}px`;
            el.style.width = `${rect.width + inspectPadding * 2}px`;
            el.style.height = `${rect.height + inspectPadding * 2}px`;
            el.style.opacity = "1";
        };

        const mark = () => {
            const shifting = shiftHeld();
            if (shifting) demo.setAttribute("data-shift-inspect", "");
            else demo.removeAttribute("data-shift-inspect");
            if (paused) demo.style.pointerEvents = shifting ? "" : "none";
            const next = shifting && hovered && hovered !== demo && demo.contains(hovered) ? hovered : null;
            if (next === marked) return;
            marked = next;
            positionBox(box, next);
        };

        const selectedObserver = new ResizeObserver(() => positionBox(selectedBox, selected));

        const markSelected = () => {
            selectedObserver.disconnect();
            if (selected) selectedObserver.observe(selected);
            positionBox(selectedBox, selected);
        };

        const setPaused = (next) => {
            if (next === paused) return;
            paused = next;
            setPausedState(next);
            if (paused) {
                frozenEls = [...demo.querySelectorAll(":hover")];
                frozenEls.forEach((el) => el.setAttribute("data-hover", ""));
                demo.style.pointerEvents = shiftHeld() ? "" : "none";
            } else {
                frozenEls.forEach((el) => el.removeAttribute("data-hover"));
                frozenEls = [];
                demo.style.pointerEvents = "";
            }
        };

        const resolveTarget = (target) => (target instanceof SVGElement ? target.closest("svg") ?? target : target);

        const over = (event) => {
            hovered = resolveTarget(event.target);
            mark();
        };
        const out = (event) => {
            if (root.contains(event.relatedTarget)) return;
            hovered = null;
            mark();
        };
        const onClick = (event) => {
            if (!event.shiftKey && !shiftHeld()) return;
            const target = resolveTarget(event.target);
            if (!target || target === demo || !demo.contains(target)) return;
            event.preventDefault();
            event.stopPropagation();
            selected = target;
            onSelectRef.current?.(selected);
            markSelected();
        };
        const blockDemoEvent = (event) => {
            const shifting = event.shiftKey || shiftHeld();
            if (!paused && !shifting) return;
            if (paused && shifting && (event.type === "click" || event.type === "mouseover" || event.type === "mouseout")) return;
            event.preventDefault();
            event.stopPropagation();
        };
        const onDocPointerDown = (event) => {
            if (!selected || event.shiftKey || shiftHeld()) return;
            const target = event.target;
            if (!(target instanceof Element)) return;
            if (selected.contains(target) || target.closest("[data-properties], [data-color-popover], [data-solid]")) return;
            selected = null;
            onSelectRef.current?.(null);
            markSelected();
        };
        const onKeyDown = (event) => {
            if (event.key === "Escape" && selected) {
                selected = null;
                onSelectRef.current?.(null);
                markSelected();
                return;
            }
            if (
                !event.repeat &&
                !event.metaKey &&
                !event.ctrlKey &&
                !event.altKey &&
                event.key.toLowerCase() === "p" &&
                !(event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable='true']"))
            ) {
                event.preventDefault();
                setPaused(!paused);
            }
        };

        const observer = new ResizeObserver(() => {
            if (marked) positionBox(box, marked);
            if (selected) markSelected();
        });
        observer.observe(root);

        const blockedEvents = ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu", "mouseenter", "mouseleave", "mouseover", "mouseout", "input", "change", "keydown", "keyup"];
        blockedEvents.forEach((type) => demo.addEventListener(type, blockDemoEvent, true));

        root.addEventListener("mouseover", over, true);
        root.addEventListener("mouseout", out, true);
        root.addEventListener("click", onClick, true);
        document.addEventListener("pointerdown", onDocPointerDown, true);
        window.addEventListener("keydown", onKeyDown, true);
        const stopShift = onShift(mark);
        mark();
        return () => {
            setPaused(false);
            demo.removeAttribute("data-shift-inspect");
            onSelectRef.current?.(null);
            observer.disconnect();
            selectedObserver.disconnect();
            blockedEvents.forEach((type) => demo.removeEventListener(type, blockDemoEvent, true));
            root.removeEventListener("mouseover", over, true);
            root.removeEventListener("mouseout", out, true);
            root.removeEventListener("click", onClick, true);
            document.removeEventListener("pointerdown", onDocPointerDown, true);
            window.removeEventListener("keydown", onKeyDown, true);
            stopShift();
        };
    }, [id]);

    return (
        <div ref={ref} key={id} className={`component-in relative m-auto flex w-full ${id === "component-search" ? "max-w-200" : "max-w-md"} justify-center p-1`}>
            <div ref={demoRef} className="flex w-full justify-center">
                <DemoPauseContext.Provider value={pausedState}>
                    <ComponentDemo id={id} variant={variant} />
                </DemoPauseContext.Provider>
            </div>
            <div ref={selectedBoxRef} className="inspect-box pointer-events-none absolute" style={{ opacity: 0 }} />
            <div ref={boxRef} className="inspect-box pointer-events-none absolute" style={{ opacity: 0 }} />
        </div>
    );
}

function ComponentPreviewSection({ section, ctx }) {
    const id = ctx?.selectedComponent;
    const [variant, setVariant] = useState(null);
    if (!id || !String(id).startsWith("component-")) return <PlaceholderSection section={{ label: section.label ?? "no component selected\nselect a component to preview it" }} />;
    const variants = componentVariants[id];
    const activeVariant = variants?.some((option) => option.value === variant) ? variant : variants?.[0]?.value;
    return (
        <div className="relative flex min-h-0 flex-1 overflow-auto scrollbar-none [&::-webkit-scrollbar]:hidden">
            {variants && (
                <div className="absolute right-0 top-0 z-10">
                    <Dropdown options={variants} value={activeVariant} onChange={setVariant} />
                </div>
            )}
            <DemoStage key={`${id}:${activeVariant ?? ""}`} id={id} variant={activeVariant} onSelectElement={ctx?.selectElement} />
        </div>
    );
}

const readCornerRadius = (element) => {
    if (!element) return "";
    const raw = element.style.borderRadius || getComputedStyle(element).borderTopLeftRadius;
    const px = parseFloat(raw);
    if (!Number.isFinite(px)) return raw || "0";
    if (px >= 9999) return "inf";
    return String(Math.round(px * 100) / 100);
};

const applyCornerRadius = (element, input) => {
    const trimmed = input.trim().toLowerCase();
    if (!trimmed) return false;
    if (trimmed === "inf" || trimmed === "rounded-full" || trimmed === "full") {
        element.style.borderRadius = "9999px";
        return true;
    }
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
        element.style.borderRadius = `${Math.max(0, parseFloat(trimmed))}px`;
        return true;
    }
    if (/^\d+(\.\d+)?(px|rem|em|%)$/.test(trimmed)) {
        element.style.borderRadius = trimmed;
        return true;
    }
    return false;
};

const paintProps = ["backgroundImage", "backgroundClip", "backgroundOrigin", "color", "webkitTextFillColor", "borderColor", "borderWidth", "borderStyle"];
const paintState = new WeakMap();
const isGradient = (value) => typeof value === "string" && /gradient\(/i.test(value);
const fillLayer = (fill) => (/gradient\(|url\(/i.test(fill) ? fill : `linear-gradient(${fill}, ${fill})`);

const cssColorToHex = (css) => {
    const match = /rgba?\(([^)]+)\)/.exec(css ?? "");
    if (!match) return "#ffffff";
    const [r, g, b, a = 1] = match[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    const part = (channel) => Math.round(channel).toString(16).padStart(2, "0");
    return `#${part(r)}${part(g)}${part(b)}${a === 1 ? "" : part(a * 255)}`;
};

const paintFor = (element) => {
    let state = paintState.get(element);
    if (!state) {
        const style = getComputedStyle(element);
        const computedText = style.color;
        const computedStroke = style.borderTopColor;
        const isTextGradient = style.webkitTextFillColor === "transparent" && isGradient(style.backgroundImage);
        state = {
            text: isTextGradient ? style.backgroundImage : (computedText ? cssColorToHex(computedText) : null),
            stroke: computedStroke ? cssColorToHex(computedStroke) : null,
            fill: isTextGradient ? style.backgroundColor : style.backgroundImage !== "none" ? style.backgroundImage : style.backgroundColor,
            borderWidth: parseFloat(style.borderTopWidth) || 0,
            inline: Object.fromEntries(paintProps.map((prop) => [prop, element.style[prop]])),
        };
        paintState.set(element, state);
    }
    return state;
};

const applyPaint = (element, state) => {
    paintProps.forEach((prop) => {
        element.style[prop] = state.inline[prop];
    });
    element.style.removeProperty("-webkit-background-clip");
    const textGradient = isGradient(state.text);
    const strokeGradient = isGradient(state.stroke);
    if (!textGradient && !strokeGradient) {
        if (state.text) element.style.color = state.text;
        if (state.stroke) element.style.borderColor = state.stroke;
        return;
    }
    const layers = [];
    const clips = [];
    const origins = [];
    if (textGradient) {
        layers.push(state.text);
        clips.push("text");
        origins.push("padding-box");
        element.style.webkitTextFillColor = "transparent";
    } else if (state.text) {
        element.style.color = state.text;
    }
    layers.push(fillLayer(state.fill));
    clips.push(strokeGradient ? "padding-box" : "border-box");
    origins.push("padding-box");
    if (strokeGradient) {
        layers.push(state.stroke);
        clips.push("border-box");
        origins.push("border-box");
        element.style.borderColor = "transparent";
        if (!state.borderWidth) {
            element.style.borderWidth = "2px";
            element.style.borderStyle = "solid";
        }
    } else if (state.stroke) {
        element.style.borderColor = state.stroke;
    }
    element.style.backgroundImage = layers.join(", ");
    element.style.backgroundClip = clips.join(", ");
    element.style.setProperty("-webkit-background-clip", clips.join(", "));
    element.style.backgroundOrigin = origins.join(", ");
};

function PaintField({ element, kind, label }) {
    const [, refresh] = useState(0);
    const state = paintFor(element);
    const value = state[kind] ?? cssColorToHex(getComputedStyle(element)[kind === "text" ? "color" : "borderTopColor"]);

    useEffect(() => {
        if (isGradient(state.text) || isGradient(state.stroke)) applyPaint(element, state);
    }, [element, state]);

    return (
        <ColorPicker
            alpha
            gradient
            label={label}
            value={value}
            onChange={(next) => {
                state[kind] = next;
                applyPaint(element, state);
                refresh((count) => count + 1);
            }}
        />
    );
}

const readPadding = (element) => {
    if (!element) return "";
    const style = getComputedStyle(element);
    const sides = [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map((side) => String(Math.round(parseFloat(side) * 100) / 100));
    if (sides.every((side) => side === sides[0])) return sides[0];
    if (sides[0] === sides[2] && sides[1] === sides[3]) return `${sides[0]} ${sides[1]}`;
    return sides.join(" ");
};

const applyPadding = (element, input) => {
    const parts = input.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!parts.length || parts.length > 4) return false;
    const values = parts.map((part) => {
        if (/^\d+(\.\d+)?$/.test(part)) return `${part}px`;
        return /^\d+(\.\d+)?(px|rem|em|%)$/.test(part) ? part : null;
    });
    if (values.some((value) => value === null)) return false;
    element.style.padding = values.join(" ");
    return true;
};

const radiusScrub = {
    start: (element) => parseFloat(readCornerRadius(element)),
    set: (element, next) => {
        element.style.borderRadius = `${next}px`;
    },
};

const paddingScrub = {
    start: (element) => parseFloat(getComputedStyle(element).paddingTop),
    set: (element, next) => {
        element.style.padding = `${next}px`;
    },
};

const readFontSize = (element) => {
    if (!element) return "";
    const px = parseFloat(getComputedStyle(element).fontSize);
    if (!Number.isFinite(px)) return "0";
    return String(Math.round(px * 100) / 100);
};

const applyFontSize = (element, input) => {
    const trimmed = input.trim().toLowerCase();
    if (!trimmed) return false;
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
        element.style.fontSize = `${Math.max(0, parseFloat(trimmed))}px`;
        return true;
    }
    if (/^\d+(\.\d+)?(px|rem|em|%)$/.test(trimmed)) {
        element.style.fontSize = trimmed;
        return true;
    }
    return false;
};

const fontSizeScrub = {
    start: (element) => parseFloat(getComputedStyle(element).fontSize) || 12,
    set: (element, next) => {
        element.style.fontSize = `${next}px`;
    },
};

function PropertyField({ element, label, icon: Icon, read, apply, scrub }) {
    const [draft, setDraft] = useState(null);
    const [, refresh] = useState(0);

    useEffect(() => {
        setDraft(null);
    }, [element]);

    const handlers = useScrub({
        value: scrub.start(element),
        per: 0.5,
        min: 0,
        onScrub: (next) => {
            scrub.set(element, next);
            refresh((count) => count + 1);
        },
    });

    return (
        <div className="flex flex-col gap-1.5">
            <span className={labelClass}>{label}</span>
            <div className="flex h-8 shrink-0 items-center gap-2 rounded-lg border-2 border-stroke bg-toolbar px-2">
                <Icon className="size-3.5 shrink-0 text-text-white/45" />
                <input
                    {...handlers}
                    value={draft ?? read(element)}
                    onChange={(event) => {
                        const next = event.target.value;
                        setDraft(next);
                        apply(element, next);
                    }}
                    onFocus={() => setDraft(read(element))}
                    onBlur={() => setDraft(null)}
                    onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === "Enter") event.currentTarget.blur();
                        else if (event.key === "Escape") {
                            setDraft(null);
                            event.currentTarget.blur();
                        }
                    }}
                    placeholder="0"
                    spellCheck={false}
                    autoComplete="off"
                    className="min-w-0 flex-1 cursor-ew-resize touch-none bg-transparent text-xs text-text-white outline-none placeholder:text-text-white/40 focus:cursor-text"
                />
            </div>
        </div>
    );
}

const backgroundClassPattern = /(?:^|\s)bg-(toolbar|tb-button|button)(?:\s|$)/;

const backgroundOverrides = new WeakMap();

const solidLayer = (value) => (/gradient\(/i.test(value) ? value : `linear-gradient(${value}, ${value})`);

function BackgroundField({ element, token, ctx }) {
    const [, refresh] = useState(0);
    const override = backgroundOverrides.get(element);

    if (override === undefined) {
        return (
            <div className="flex w-full min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-xs text-text-white">background color</span>
                <Button
                    className="h-7 px-3 py-0"
                    onClick={() => {
                        const start = ctx?.tokenValue?.(token) || "#000000";
                        backgroundOverrides.set(element, start);
                        element.style.backgroundImage = solidLayer(start);
                        refresh((count) => count + 1);
                    }}
                >
                    override
                </Button>
            </div>
        );
    }

    return (
        <ColorPicker
            alpha
            gradient
            label="background color"
            value={override}
            onChange={(next) => {
                backgroundOverrides.set(element, next);
                element.style.backgroundImage = solidLayer(next);
                refresh((count) => count + 1);
            }}
        />
    );
}

function WindowPaintRow({ label, kind, token, ctx, gradient = false }) {
    const hasOverride = ctx?.windowPaint?.[kind] !== undefined;

    if (!hasOverride) {
        return (
            <div className="flex w-full min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-xs text-text-white">{label}</span>
                <Button className="h-7 px-3 py-0" onClick={() => {
                    const current = ctx?.tokenValue?.(token) || "#000000";
                    ctx?.setWindowPaint?.(kind, current);
                }}>
                    override
                </Button>
            </div>
        );
    }

    return (
        <ColorPicker
            alpha
            gradient={gradient}
            label={label}
            value={ctx?.windowPaint?.[kind]}
            onChange={(next) => ctx?.setWindowPaint?.(kind, next)}
        />
    );
}


function StateNumberField({ label, icon: Icon, value, onChange }) {
    const [draft, setDraft] = useState(null);
    const handlers = useScrub({ value, per: 0.01, min: 0, decimals: 2, onScrub: onChange });

    return (
        <div className="flex flex-col gap-1.5">
            <span className={labelClass}>{label}</span>
            <div className="flex h-8 shrink-0 items-center gap-2 rounded-lg border-2 border-stroke bg-toolbar px-2">
                <Icon className="size-3.5 shrink-0 text-text-white/45" />
                <input
                    {...handlers}
                    value={draft ?? String(value)}
                    onChange={(event) => {
                        const text = event.target.value;
                        setDraft(text);
                        const number = Number(text);
                        if (text.trim() && Number.isFinite(number) && number >= 0) onChange(number);
                    }}
                    onFocus={() => setDraft(String(value))}
                    onBlur={() => setDraft(null)}
                    onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === "Enter") event.currentTarget.blur();
                        else if (event.key === "Escape") {
                            setDraft(null);
                            event.currentTarget.blur();
                        }
                    }}
                    placeholder="1"
                    spellCheck={false}
                    autoComplete="off"
                    className="min-w-0 flex-1 cursor-ew-resize touch-none bg-transparent text-xs text-text-white outline-none placeholder:text-text-white/40 focus:cursor-text"
                />
            </div>
        </div>
    );
}

const stateEntries = new Set();
const stateOwners = new WeakMap();
let stateCounter = 0;

const stateEntryFor = (element) => {
    let entry = stateOwners.get(element);
    if (entry) return entry;
    stateEntries.forEach((other) => {
        if (other.element.isConnected) return;
        other.style.remove();
        stateEntries.delete(other);
    });
    entry = { element, id: `ov${++stateCounter}`, style: document.createElement("style"), values: {} };
    element.setAttribute("data-ov", entry.id);
    document.head.appendChild(entry.style);
    stateEntries.add(entry);
    stateOwners.set(element, entry);
    return entry;
};

const stateRule = (selector, values, element) => {
    const { bg, stroke, scale, scaleX, scaleY, opacity } = values;
    const declarations = [];
    if (isGradient(stroke)) {
        const base = paintFor(element);
        declarations.push(
            `background-image: ${fillLayer(bg ?? base.fill)}, ${stroke} !important`,
            "background-clip: padding-box, border-box !important",
            "background-origin: padding-box, border-box !important",
            "border-color: transparent !important",
        );
        if (!base.borderWidth) declarations.push("border-width: 2px !important", "border-style: solid !important");
    } else {
        if (bg) declarations.push(`background-image: ${solidLayer(bg)} !important`);
        if (stroke) declarations.push(`border-color: ${stroke} !important`);
    }
    if (scale !== undefined || scaleX !== undefined || scaleY !== undefined) {
        const overall = scale ?? 1;
        const round = (number) => Math.round(number * 1000) / 1000;
        declarations.push(`scale: ${round((scaleX ?? 1) * overall)} ${round((scaleY ?? 1) * overall)} !important`);
    }
    if (opacity !== undefined) {
        declarations.push(`opacity: ${Math.round(opacity * 1000) / 1000} !important`);
    }
    return declarations.length ? `${selector} { ${declarations.join("; ")}; }` : "";
};

const splitSelectors = (text) => {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let index = 0; index < text.length; index++) {
        const char = text[index];
        if (char === "(" || char === "[") depth++;
        else if (char === ")" || char === "]") depth--;
        else if (char === "," && depth === 0) {
            parts.push(text.slice(start, index));
            start = index + 1;
        }
    }
    parts.push(text.slice(start));
    return parts;
};

const hasPseudoState = (element, pseudo) => {
    const marker = `:${pseudo}`;
    const matchesAny = (selector) =>
        splitSelectors(selector).some((part) => {
            if (!part.includes(marker)) return false;
            try {
                return element.matches(part.split(marker).join(":not(.nx-none)"));
            } catch {
                return false;
            }
        });
    const visit = (rules, parent) => {
        for (const rule of rules) {
            if (rule.selectorText !== undefined) {
                const full = parent ? rule.selectorText.replace(/&/g, `:is(${parent})`) : rule.selectorText;
                if (matchesAny(full)) return true;
                if (rule.cssRules?.length && visit(rule.cssRules, full)) return true;
            } else if (rule.cssRules && visit(rule.cssRules, parent)) {
                return true;
            }
        }
        return false;
    };
    for (const sheet of document.styleSheets) {
        try {
            if (visit(sheet.cssRules, "")) return true;
        } catch {
            continue;
        }
    }
    return false;
};

const stateKinds = ["hover", "active", "focus"];

const selectedAttrMarkers = ["[aria-selected", "[data-active", "[data-checked", "[data-state", "[aria-current", "[aria-pressed"];

const hasSelectedState = (element) => {
    const attrNames = ["aria-selected", "data-active", "data-checked", "data-state", "aria-current", "aria-pressed"];
    if (attrNames.some((attr) => element.hasAttribute(attr))) return true;
    const matchesAny = (selector) =>
        selectedAttrMarkers.some((marker) => {
            if (!selector.includes(marker)) return false;
            try {
                const stripped = selector.replace(new RegExp(`\\${marker}[^\\]]*\\]`, "g"), ":not(.nx-none)");
                return element.matches(stripped);
            } catch {
                return false;
            }
        });
    const visit = (rules, parent) => {
        for (const rule of rules) {
            if (rule.selectorText !== undefined) {
                const full = parent ? rule.selectorText.replace(/&/g, `:is(${parent})`) : rule.selectorText;
                if (matchesAny(full)) return true;
                if (rule.cssRules?.length && visit(rule.cssRules, full)) return true;
            } else if (rule.cssRules && visit(rule.cssRules, parent)) {
                return true;
            }
        }
        return false;
    };
    for (const sheet of document.styleSheets) {
        try {
            if (visit(sheet.cssRules, "")) return true;
        } catch {
            continue;
        }
    }
    return false;
};

const transientClasses = new Set(["component-in", "feature-flash", "panel-in", "panel-out", "explorer-row-in", "tab-layout-in", "notification-in", "notification-out"]);
const selectorCache = new WeakMap();

const componentSelector = (element) => {
    if (selectorCache.has(element)) return selectorCache.get(element);
    const tokens = [...element.classList].filter((token) => !transientClasses.has(token));
    const selector = tokens.length ? `${element.localName}${tokens.map((token) => `.${CSS.escape(token)}`).join("")}` : null;
    selectorCache.set(element, selector);
    return selector;
};

const mirroredProps = /^(padding|border|background|color$|-webkit-text-fill-color|-webkit-background-clip|font-size|transition|scale|opacity)/;
const inlineBase = new WeakMap();
const overrideRules = new Map();
let overrideSheet = null;

const flushOverrides = () => {
    if (!overrideSheet) {
        overrideSheet = document.createElement("style");
        document.head.appendChild(overrideSheet);
    }
    overrideSheet.textContent = [...overrideRules].map(([selector, text]) => `${selector} { ${text} }`).join("\n");
};

const mirrorInline = (element) => {
    const selector = componentSelector(element);
    const base = inlineBase.get(element);
    if (!selector || !base) return;
    const declarations = [];
    for (let index = 0; index < element.style.length; index++) {
        const prop = element.style[index];
        if (!mirroredProps.test(prop)) continue;
        const value = element.style.getPropertyValue(prop);
        if (base.get(prop) === value) continue;
        declarations.push(`${prop}: ${value} !important;`);
    }
    if (declarations.length) overrideRules.set(selector, declarations.join(" "));
    else overrideRules.delete(selector);
    flushOverrides();
};

export const clearComponentOverrides = () => {
    overrideRules.clear();
    overrideSheet?.remove();
    overrideSheet = null;
    stateEntries.forEach((entry) => {
        entry.values = {};
        writeStateStyle(entry);
    });
};

function useComponentOverrideSync(element) {
    useEffect(() => {
        if (!element || !element.isConnected) return;
        if (!inlineBase.has(element)) {
            const snapshot = new Map();
            for (let index = 0; index < element.style.length; index++) {
                const prop = element.style[index];
                snapshot.set(prop, element.style.getPropertyValue(prop));
            }
            inlineBase.set(element, snapshot);
        }
        const observer = new MutationObserver(() => mirrorInline(element));
        observer.observe(element, { attributes: true, attributeFilter: ["style"] });
        return () => observer.disconnect();
    }, [element]);
}

const writeStateStyle = (entry) => {
    const base = componentSelector(entry.element) ?? `[data-ov="${entry.id}"]`;
    const focusValues = entry.values.focus ?? {};
    const selectedValues = entry.values.selected ?? {};
    entry.style.textContent = [
        stateRule(`${base}:hover, ${base}[data-hover]`, entry.values.hover ?? {}, entry.element),
        stateRule(`${base}:active`, entry.values.active ?? {}, entry.element),
        stateRule(`${base}:focus-visible, ${base}:focus`, focusValues, entry.element),
        stateRule(
            `${base}[aria-selected="true"], ${base}[data-active="true"], ${base}[data-checked="true"], ${base}[data-state="active"], ${base}[data-state="checked"], ${base}[aria-current], ${base}[aria-pressed="true"]`,
            selectedValues, entry.element,
        ),
    ].join(" ");
};

function StatesSection({ element }) {
    const [, refresh] = useState(0);
    const entryRef = useRef(null);
    if (!entryRef.current || entryRef.current.element !== element) {
        entryRef.current = stateEntryFor(element);
    }
    const entry = entryRef.current;
    const style = element?.isConnected ? getComputedStyle(element) : null;

    const [available] = useState(() => ({
        hover:    hasPseudoState(element, "hover"),
        active:   hasPseudoState(element, "active"),
        selected: hasSelectedState(element),
    }));

    const visibleKinds = ["hover", "active", "selected"].filter((k) => available[k]);
    if (visibleKinds.length === 0) return null;

    const update = (kind, key, next) => {
        entry.values[kind] = { ...entry.values[kind], [key]: next };
        writeStateStyle(entry);
        refresh((n) => n + 1);
    };

    const hasAnyOverride = visibleKinds.some((kind) => {
        const values = entry.values[kind];
        return values && Object.keys(values).length > 0;
    });

    const resetAll = () => {
        visibleKinds.forEach((kind) => {
            delete entry.values[kind];
        });
        writeStateStyle(entry);
        refresh((n) => n + 1);
    };

    return (
        <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className={mutedClass}>states</span>
                    <Divider className="w-full" />
                </div>
                {hasAnyOverride && (
                    <button
                        type="button"
                        className="shrink-0 text-[10px] text-text-white/35 transition-colors duration-100 hover:text-text-white/70"
                        onClick={resetAll}
                    >
                        reset all
                    </button>
                )}
            </div>
            {visibleKinds.map((kind) => {
                const values = entry.values[kind];
                const label = kind === "selected" && element?.hasAttribute("data-checked") ? "on" : kind;
                const overridden = values && Object.keys(values).length > 0;
                return (
                    <div key={kind} className="flex flex-col gap-2">
                        <span className="text-xs text-text-white/70">{label}</span>
                        <div className="flex flex-col gap-2 pl-3">
                            <ColorPicker
                                alpha gradient
                                label="bg color"
                                value={values?.bg ?? cssColorToHex(style?.backgroundColor)}
                                onChange={(next) => update(kind, "bg", next)}
                            />
                            <ColorPicker
                                alpha gradient
                                label="stroke color"
                                value={values?.stroke ?? cssColorToHex(style?.borderTopColor)}
                                onChange={(next) => update(kind, "stroke", next)}
                            />
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

const tailwindPresets = [
    { label: "linear",      css: "linear" },
    { label: "ease",        css: "ease" },
    { label: "ease-in",     css: "ease-in" },
    { label: "ease-out",    css: "ease-out" },
    { label: "ease-in-out", css: "ease-in-out" },
];

const presetCubics = {
    linear:      [0, 0, 1, 1],
    ease:        [0.25, 0.1, 0.25, 1],
    "ease-in":   [0.42, 0, 1, 1],
    "ease-out":  [0, 0, 0.58, 1],
    "ease-in-out":[0.42, 0, 0.58, 1],
};

const defaultEasing = { x1: 0.25, y1: 0.1, x2: 0.25, y2: 1 };
const defaultDuration = 300;
const defaultDelay = 0;

const easingFormatOptions = [];

function cubicBezierPath(x1, y1, x2, y2, w = 80, h = 80) {
    const px = (x) => x * w;
    const py = (y) => h - y * h;
    const steps = 48;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const mt = 1 - t;
        const bx = 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t;
        const by = 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t;
        pts.push(`${i === 0 ? "M" : "L"}${px(bx).toFixed(2)},${py(by).toFixed(2)}`);
    }
    return pts.join(" ");
}

const SNAP_ANGLES_DEG = [0, 15, 30, 45, -15, -30, -45, 90, -90, 180];
const SNAP_THRESHOLD = 0.06;

function snapY(raw) {
    for (const deg of SNAP_ANGLES_DEG) {
        const snapped = Math.tan((deg * Math.PI) / 180);
        if (Math.abs(raw - snapped) < SNAP_THRESHOLD) return snapped;
    }
    return raw;
}

function CubicBezierPreview({ x1, y1, x2, y2, onDragHandle }) {
    const W = 80;
    const H = 80;
    const pad = 12;
    const svgW = W + pad * 2;
    const svgH = H + pad * 2;
    const svgRef = useRef(null);
    const dragging = useRef(null);

    const px = (x) => pad + x * W;
    const py = (y) => pad + (H - y * H);

    const toUnitCoords = (clientX, clientY, offsetX = 0, offsetY = 0, shift) => {
        const rect = svgRef.current?.getBoundingClientRect();
        if (!rect) return null;
        const ux = (clientX - rect.left - pad) / W + offsetX;
        const uyRaw = 1 - (clientY - rect.top - pad) / H + offsetY;
        const maxOvershoot = pad / W;
        const uxClamped = Math.min(1, Math.max(0, ux));
        const uyClamped = Math.min(1 + maxOvershoot, Math.max(-maxOvershoot, uyRaw));
        const uy = shift ? snapY(uyClamped) : uyClamped;
        return { ux: uxClamped, uy };
    };

    useEffect(() => {
        const onMove = (e) => {
            if (!dragging.current) return;
            const { handle, offsetX, offsetY, shift } = dragging.current;
            const coords = toUnitCoords(e.clientX, e.clientY, offsetX, offsetY, shift || e.shiftKey);
            if (!coords) return;
            onDragHandle?.(handle, coords.ux, coords.uy);
        };
        const onUp = () => { dragging.current = null; };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onUp);
        return () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onUp);
        };
    }, [onDragHandle]);

    const startDrag = (handle, handleUx, handleUy, e) => {
        e.preventDefault();
        e.stopPropagation();
        const rect = svgRef.current?.getBoundingClientRect();
        if (!rect) return;
        const pointerUx = (e.clientX - rect.left - pad) / W;
        const pointerUy = 1 - (e.clientY - rect.top - pad) / H;
        const offsetX = handleUx - pointerUx;
        const offsetY = handleUy - pointerUy;
        dragging.current = { handle, offsetX, offsetY, shift: e.shiftKey };
    };

    return (
        <svg
            ref={svgRef}
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-full touch-none overflow-visible"
            style={{ display: "block", userSelect: "none" }}
        >
            <line x1={px(0)} y1={py(0)} x2={px(1)} y2={py(0)} stroke="currentColor" strokeOpacity="0.12" strokeWidth="1" />
            <line x1={px(0)} y1={py(1)} x2={px(1)} y2={py(1)} stroke="currentColor" strokeOpacity="0.12" strokeWidth="1" />
            <line x1={px(0)} y1={py(0)} x2={px(0)} y2={py(1)} stroke="currentColor" strokeOpacity="0.12" strokeWidth="1" />
            <line x1={px(1)} y1={py(0)} x2={px(1)} y2={py(1)} stroke="currentColor" strokeOpacity="0.12" strokeWidth="1" />
            <path
                d={`M${px(0)},${py(0)} C${px(x1)},${py(y1)} ${px(x2)},${py(y2)} ${px(1)},${py(1)}`}
                fill="none"
                stroke="var(--color-accent-stroke)"
                strokeWidth="1.8"
                strokeLinecap="round"
            />
            <line x1={px(0)} y1={py(0)} x2={px(x1)} y2={py(y1)} stroke="currentColor" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="2 2" />
            <line x1={px(1)} y1={py(1)} x2={px(x2)} y2={py(y2)} stroke="currentColor" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="2 2" />
            <circle cx={px(x1)} cy={py(y1)} r="8" fill="transparent" style={{ cursor: "grab" }}
                onPointerDown={(e) => startDrag("p1", x1, y1, e)} />
            <circle cx={px(x1)} cy={py(y1)} r="3.5" fill="var(--color-accent-stroke)" style={{ pointerEvents: "none" }} />
            <circle cx={px(x2)} cy={py(y2)} r="8" fill="transparent" style={{ cursor: "grab" }}
                onPointerDown={(e) => startDrag("p2", x2, y2, e)} />
            <circle cx={px(x2)} cy={py(y2)} r="3.5" fill="var(--color-accent-stroke)" style={{ pointerEvents: "none" }} />
        </svg>
    );
}

function CurveInput({ x1, y1, x2, y2, onChange }) {
    const fmt = (n) => String(Math.round(n * 100) / 100);
    const toStr = () => `${fmt(x1)}, ${fmt(y1)}, ${fmt(x2)}, ${fmt(y2)}`;
    const [draft, setDraft] = useState(null);

    useEffect(() => { setDraft(null); }, [x1, y1, x2, y2]);

    const commit = () => {
        const text = draft;
        setDraft(null);
        if (text === null) return;
        const parts = text.split(",").map((s) => parseFloat(s.trim()));
        if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return;
        const [nx1, ny1, nx2, ny2] = parts;
        onChange({ x1: Math.min(1, Math.max(0, nx1)), y1: ny1, x2: Math.min(1, Math.max(0, nx2)), y2: ny2 });
    };

    return (
        <input
            value={draft ?? toStr()}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => { setDraft(toStr()); e.currentTarget.select(); }}
            onBlur={commit}
            onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") { setDraft(null); e.currentTarget.blur(); }
            }}
            className="h-7 w-full min-w-0 rounded-md border-2 border-stroke bg-toolbar px-2 text-xs text-text-white outline-none placeholder:text-text-white/40"
        />
    );
}

function EasingSection({ element }) {
    const [preset, setPreset] = useState("ease");
    const [useCustom, setUseCustom] = useState(false);
    const [curve, setCurve] = useState(defaultEasing);
    const [duration, setDuration] = useState(defaultDuration);
    const [delay, setDelay] = useState(defaultDelay);

    useEffect(() => {
        setUseCustom(false);
        setPreset("ease");
        setCurve(defaultEasing);
        setDuration(defaultDuration);
        setDelay(defaultDelay);
    }, [element]);

    const applyPreset = (name) => {
        const pts = presetCubics[name];
        if (pts) setCurve({ x1: pts[0], y1: pts[1], x2: pts[2], y2: pts[3] });
        setPreset(name);
        setUseCustom(false);
    };

    const updateCurve = (key, val) => {
        setCurve((c) => ({ ...c, [key]: val }));
        setUseCustom(true);
        setPreset("custom");
    };

    const { x1, y1, x2, y2 } = curve;

    const outputEasing = useCustom || preset === "custom"
        ? `cubic-bezier(${x1.toFixed(2)}, ${y1.toFixed(2)}, ${x2.toFixed(2)}, ${y2.toFixed(2)})`
        : preset;

    const transitionValue = `all ${duration}ms ${outputEasing} ${delay}ms`;

    const applyToElement = () => {
        if (!element) return;
        element.style.transition = transitionValue;
    };

    const resetElement = () => {
        if (!element) return;
        element.style.transition = "";
        setDuration(defaultDuration);
        setDelay(defaultDelay);
        setCurve(defaultEasing);
        setPreset("ease");
        setUseCustom(false);
    };

    const presetOptions = tailwindPresets.map((p) => ({ value: p.label, label: p.label }));
    if (useCustom || preset === "custom") {
        presetOptions.push({ value: "custom", label: "custom" });
    }

    return (
        <div className="flex flex-col gap-2.5">
            <div className="flex flex-col gap-1.5">
                <span className={mutedClass}>easing & transitions</span>
                <Divider className="w-full" />
            </div>

            <Dropdown
                label="preset"
                size="sm"
                options={presetOptions}
                value={preset}
                onChange={applyPreset}
            />

            <div className="w-full rounded-lg border-2 border-stroke bg-toolbar p-1.5 text-text-white aspect-square">
                    <CubicBezierPreview
                        x1={x1} y1={y1} x2={x2} y2={y2}
                        onDragHandle={(handle, ux, uy) => {
                            if (handle === "p1") {
                                updateCurve("x1", ux);
                                updateCurve("y1", uy);
                            } else {
                                updateCurve("x2", ux);
                                updateCurve("y2", uy);
                            }
                        }}
                    />
                </div>

            <CurveInput x1={x1} y1={y1} x2={x2} y2={y2} onChange={(next) => { setCurve(next); setUseCustom(true); setPreset("custom"); }} />

            <Slider
                size="sm"
                label="duration"
                min={0}
                max={2000}
                step={10}
                unit="ms"
                value={duration}
                onChange={setDuration}
                className="w-full max-w-full"
            />

            <Slider
                size="sm"
                label="delay"
                min={0}
                max={1000}
                step={10}
                unit="ms"
                value={delay}
                onChange={setDelay}
                className="w-full max-w-full"
            />

            {element && (
                <div className="flex gap-1.5">
                    <Button className="h-7 flex-1 px-3 py-0" onClick={applyToElement}>
                        apply
                    </Button>
                    <button
                        type="button"
                        title="reset transition"
                        onClick={resetElement}
                        className="flex shrink-0 cursor-pointer items-center justify-center rounded-[0.5625rem] border border-stroke px-2.5 py-1 text-text-white/60 transition-colors duration-150 ease-slow hover:bg-hover"
                    >
                        <IconRestore strokeWidth={2} className="size-3.5" />
                    </button>
                </div>
            )}
        </div>
    );
}

function ComponentPropertiesSection({ ctx }) {
    const element = ctx?.selectedElement;
    useComponentOverrideSync(element);

    if (!ctx?.selectedComponent) {
        return (
            <div data-properties className="flex flex-col gap-2.5">
                <TextField
                    label="name"
                    placeholder="theme name"
                    value={ctx?.themeName ?? ""}
                    onValueChange={ctx?.setThemeName}
                />
                <TextField
                    label="author"
                    placeholder="discord @handle"
                    value={ctx?.themeAuthor ?? ""}
                    onValueChange={ctx?.setThemeAuthor}
                />
                <WindowPaintRow label="stroke" kind="stroke" token="--color-stroke" ctx={ctx} gradient />
                <WindowPaintRow label="bg" kind="bg" token="--background-image-toolbar" ctx={ctx} gradient />
            </div>
        );
    }

    if (!element || !element.isConnected) {
        return <PlaceholderSection section={{ label: "no element selected\nshift+click an element to inspect" }} />;
    }

    const backgroundToken = backgroundClassPattern.exec(typeof element.className === "string" ? element.className : "")?.[1];
    if (backgroundToken) {
        return (
            <div data-properties className="flex flex-col gap-2.5">
                <BackgroundField key={element.isConnected ? backgroundToken : ""} element={element} token={`--background-image-${backgroundToken}`} ctx={ctx} />
                <PropertyField element={element} label="padding" icon={IconBoxPadding} read={readPadding} apply={applyPadding} scrub={paddingScrub} />
                <StatesSection key={element} element={element} />
                
            </div>
        );
    }

    return (
        <div data-properties className="flex flex-col gap-2.5">
            <PropertyField element={element} label="corner radius" icon={IconBorderCorners} read={readCornerRadius} apply={applyCornerRadius} scrub={radiusScrub} />
            <PropertyField element={element} label="padding" icon={IconBoxPadding} read={readPadding} apply={applyPadding} scrub={paddingScrub} />
            <PropertyField element={element} label="text size" icon={IconAbc} read={readFontSize} apply={applyFontSize} scrub={fontSizeScrub} />
            <PaintField element={element} kind="text" label="text color" />
            <PaintField element={element} kind="stroke" label="stroke color" />
            <StatesSection key={element} element={element} />
                
        </div>
    );
}

function ProjectSection({ section, onAction, ctx }) {
    const selected = ctx?.selectedProject === section.id;
    return (
        <div className="flex w-full min-w-0 items-center gap-2">
            <button
                type="button"
                data-solid
                onClick={() => {
                    ctx?.selectProject?.(section);
                    if (!section.locked) onAction?.(section.id);
                }}
                className={`w-full min-w-0 flex-1 cursor-pointer truncate rounded-lg border-2 bg-button px-2.5 py-1 text-left text-xs leading-4 text-text-black transition-[background-color,scale,border-color] duration-150 ease-slow active:scale-[0.98] ${
                    selected ? "border-accent-stroke" : "border-stroke"
                }`}
            >
                {section.label}
            </button>
            {!section.locked && (
            <button
                type="button"
                data-solid
                onClick={() => onAction?.(`${section.id}-delete`)}
                className="shrink-0 cursor-pointer rounded-md border-2 border-transparent p-1.5 text-text-white/60 transition-colors hover:border-hover"
            >
                <IconTrash strokeWidth={2} className="size-4.5" />
            </button>
            )}
        </div>
    );
}

function ComponentSection({ section, ctx }) {
    const active = ctx?.selectedComponent === section.id;
    return (
        <button
            type="button"
            data-solid
            onClick={() => ctx?.selectComponent?.(section)}
            className={`w-full min-w-0 cursor-pointer truncate rounded-lg border-2 border-transparent px-2.5 py-1 text-left text-xs leading-4 text-text-white transition-colors duration-150 ease-out ${
                active ? "bg-stroke" : "hover:bg-hover"
            }`}
        >
            {section.label}
        </button>
    );
}

function ColorTokenSection({ section, ctx }) {
    const stored = ctx?.tokenValue?.(section.token) ?? "#ffffff";
    return (
        <ColorPicker
            alpha
            gradient={section.gradient}
            placement="right"
            value={stored}
            onChange={(next) => ctx?.setToken?.(section.token, next)}
            renderTrigger={({ ref, open, swatch, onClick }) => (
                <button
                    ref={ref}
                    type="button"
                    data-solid
                    onClick={() => {
                        ctx?.selectComponent?.(section);
                        onClick();
                    }}
                    className={`flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border-2 border-transparent px-2.5 py-1 text-left text-xs leading-4 text-text-white transition-colors duration-150 ease-out ${
                        ctx?.selectedComponent === section.id || open ? "bg-stroke" : "hover:bg-hover"
                    }`}
                >
                    <span className="checker relative size-3.5 shrink-0 overflow-hidden rounded-sm border border-text-white/20">
                        <span className="absolute inset-0" style={{ background: swatch }} />
                    </span>
                    <span className="min-w-0 truncate">{section.label}</span>
                </button>
            )}
        />
    );
}

const fillKinds = new Set(["dropdown", "text", "list", "color", "area", "project"]);

export function Stack({ direction, sections, gap, bg, fill: fillHeight = false, read, write, onAction, flag, ctx }) {
    const horizontal = direction === "horizontal";
    const ref = useRef(null);
    const swaps = useSwitchCount(ctx?.swapKey);
    useScrollFade(ref, horizontal || fillHeight, horizontal ? "x" : "y");
    const custom = gap !== undefined && gap !== null && gap !== "";
    const filled = Boolean(bg);
    const style = { ...(custom ? { gap: Number.isFinite(Number(gap)) ? `calc(var(--spacing) * ${gap})` : gap } : {}), ...(typeof bg === "string" ? { backgroundColor: bg } : {}) };
    return (
        <div
            ref={ref}
            className={
                horizontal
                    ? `scroll-fade-x flex min-w-0 flex-row ${fillHeight ? "h-full items-stretch" : "items-start"} ${custom ? "" : "gap-2.5"} overflow-x-auto scrollbar-none [&::-webkit-scrollbar]:hidden ${filled ? `rounded-lg p-2 ${bg === true ? "bg-toolbar" : ""}` : "-mx-1 -my-0.5 px-1 py-0.5"}`
                    : `flex min-w-0 flex-col ${fillHeight ? "scroll-fade-y min-h-0 flex-1 overflow-y-auto overflow-x-hidden scrollbar-none [&::-webkit-scrollbar]:hidden" : ""} ${custom ? "" : "gap-2.5"} ${filled ? `rounded-lg p-2 ${bg === true ? "bg-toolbar" : ""}` : ""}`
            }
            style={style}
        >
            {sections.map((child, index) => {
                if (child.kind === "hidden") return null;
                const key = child.id ?? `${child.kind}-${index}`;
                const node = <Section section={child} read={read} write={write} onAction={onAction} flag={flag} ctx={ctx} />;
                if (!horizontal || child.kind === "divider-v") return <Fragment key={key}>{node}</Fragment>;
                return (
                    <div key={key} className={`${child.grow ? "min-w-48 flex-1" : `max-w-full shrink-0 ${fillKinds.has(child.kind) ? "w-44" : ""}`} ${fillHeight ? "*:data-group:h-full" : ""} ${child.swapIn && swaps ? "tab-layout-in" : ""}`}>
                        {node}
                    </div>
                );
            })}
        </div>
    );
}

export function PanelSearch({ value, onChange, placeholder }) {
    return (
        <div className="flex h-8 shrink-0 items-center gap-2 rounded-lg border-2 border-stroke bg-toolbar px-2">
            <IconSearch className="size-3.5 shrink-0 text-text-white/45" />
            <input
                value={value}
                onChange={(event) => onChange?.(event.target.value)}
                placeholder={placeholder}
                spellCheck={false}
                autoComplete="off"
                className="min-w-0 flex-1 bg-transparent text-xs text-text-white outline-none placeholder:text-text-white/40"
            />
            {value && (
                <button
                    type="button"
                    onClick={() => onChange?.("")}
                    className="shrink-0 cursor-pointer rounded p-0.5 text-text-white/50 transition-colors hover:bg-hover hover:text-text-white"
                >
                    <IconX className="size-3.5" />
                </button>
            )}
        </div>
    );
}

function GroupSection({ section, read, write, onAction, flag, ctx }) {
    return (
        <div
            data-group
            className={`relative flex shrink-0 flex-col gap-2.5 rounded-lg border-2 border-stroke px-2.5 pb-2.5 pt-2 ${section.bg === true ? "bg-toolbar" : ""}`}
            style={{
                ...(typeof section.bg === "string" ? { backgroundColor: section.bg } : {}),
                ...(section.widen ? { paddingRight: `calc(var(--spacing) * ${2.5 + section.widen})` } : {}),
                ...(section.width ? { width: section.width } : {}),
                ...(section.switcher ? { paddingTop: "calc(var(--spacing) * 2.5)" } : {}),
            }}
        >
            <div className={`flex flex-col gap-2.5 ${section.fillContent ? "min-h-0 flex-1" : ""}`} style={section.widen ? { width: `calc(100% + var(--spacing) * ${section.widen})` } : undefined}>
                <div className="flex flex-col gap-1.5">
                    {section.switcher ? (
                        <MiniSwitcher
                            options={section.switcher}
                            value={ctx?.switchers?.[section.id]?.value ?? section.switcher[0]}
                            onChange={ctx?.switchers?.[section.id]?.onChange}
                        />
                    ) : (
                        <span className={mutedClass}>{section.label}</span>
                    )}
                    <Divider className="w-full" />
                </div>
                <SwitchBody enabled={section.animateSwitch} swapKey={ctx?.swapKey} fill={section.fillContent}>
                    {section.search && (
                        <PanelSearch
                            value={ctx?.searches?.[section.id]?.value ?? ""}
                            onChange={ctx?.searches?.[section.id]?.onChange}
                            placeholder={section.search}
                        />
                    )}
                    <Stack direction={section.direction} sections={section.sections} gap={section.gap} fill={section.fillContent} read={read} write={write} onAction={onAction} flag={flag} ctx={ctx} />
                    {section.footer && (
                        <div className="sticky bottom-0 flex min-w-0 shrink-0 justify-end pt-1">
                            <Stack
                                direction="horizontal"
                                sections={section.footer.filter((item) => {
                                    if (item.requires === "selection" && !ctx?.selectedProject) return false;
                                    if (item.requires === "openable" && (!ctx?.selectedProject || ctx?.lockedTheme)) return false;
                                    if (item.requires === "editable" && ctx?.lockedTheme) return false;
                                    return true;
                                })}
                                read={read}
                                write={write}
                                onAction={onAction}
                                flag={flag}
                                ctx={ctx}
                            />
                        </div>
                    )}
                </SwitchBody>
            </div>
        </div>
    );
}

function Section({ section, read, write, onAction, flag, ctx }) {
    const target = (node) => (
        <div data-feature={section.id} className="feature-target min-w-0">
            {node}
        </div>
    );
    switch (section.kind) {
        case "hidden":
            return null;
        case "group":
            return <GroupSection section={section} read={read} write={write} onAction={onAction} flag={flag} ctx={ctx} />;
        case "subgroup":
            return <Stack direction={section.direction} sections={section.sections} gap={section.gap} bg={section.bg} read={read} write={write} onAction={onAction} flag={flag} ctx={ctx} />;
        case "divider-v":
            return <div className="min-h-3 shrink-0 self-stretch rounded-full bg-divider" style={{ width: "var(--divider-height)" }} />;
        case "divider-h":
            return <Divider className="w-full" />;
        case "action":
        case "action-secondary":
            return target(<ActionSection section={section} onAction={onAction} />);
        case "dropdown":
            return target(<DropdownSection section={section} read={read} write={write} />);
        case "text":
            return target(<TextSection section={section} read={read} write={write} />);
        case "number":
            return target(<TextField type="number" min={section.min} max={section.max} step={section.step} label={section.label} value={read(section)} onChange={(next) => write(section, next)} />);
        case "list":
            return target(<ListSection section={section} read={read} write={write} />);
        case "color":
            return target(<ColorSection section={section} read={read} write={write} ctx={ctx} />);
        case "project":
            return target(<ProjectSection section={section} onAction={onAction} ctx={ctx} />);
        case "component":
            return target(<ComponentSection section={section} ctx={ctx} />);
        case "component-preview":
        case "componentpreview":
            return <ComponentPreviewSection section={section} ctx={ctx} />;
        case "component-properties":
            return <ComponentPropertiesSection ctx={ctx} />;
        case "color-token":
            return target(<ColorTokenSection section={section} ctx={ctx} />);
        case "gallery":
            return <ComponentGallery />;
        case "info":
            return target(<InfoSection section={section} />);
        case "preview":
            return <PreviewSection section={section} ctx={ctx} />;
        case "placeholder":
            return <PlaceholderSection section={section} />;
        case "area":
            return <AreaSection section={section} />;
        default:
            return <SwitchSection section={section} read={read} write={write} flag={flag} ctx={ctx} />;
    }
}

const swallow = (event) => {
    if (event.button !== 0 || event.target.closest?.("[data-bind-pill]")) return;
    event.preventDefault();
    event.stopPropagation();
};

const settleTransition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)";
const slideTransition = "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)";

export function FeatureGrid({ featureId, values = {}, layout: layoutOverride, onValueChange, onAction, focus, editing = false, editable = true, binds = {}, onBind, onRestoreDefaults }) {
    const feature = features[featureId];
    const canEdit = editable && feature?.editable !== false;
    const canEditRef = useRef(canEdit);
    canEditRef.current = canEdit;
    const activeEditing = editing && canEdit;
    const bodyRef = useRef(null);
    const width = useWidth(bodyRef);
    const contentRef = useRef(null);
    const spacerRef = useRef(null);
    const [scrollable, setScrollable] = useState(false);
    const [fade, setFade] = useState(false);
    const arranged = useTabColumns(featureId, layoutOverride);
    const arrangedRef = useRef(arranged);
    arrangedRef.current = arranged;
    const nodes = useRef(new Map());
    const flipRects = useRef(null);
    const dragRef = useRef(null);
    const settleTimer = useRef(0);
    const menuId = useRef(0);
    const [draggingId, setDraggingId] = useState(null);
    const [liftedId, setLiftedId] = useState(null);
    const stroke = usePresence(activeEditing, 340);
    const [menu, setMenu] = useState(null);
    const [capturing, setCapturing] = useState(null);

    useEffect(() => {
        setMenu(null);
        setCapturing(null);
    }, [featureId]);

    useEffect(
        () =>
            onBeforeLayoutChange(() => {
                flipRects.current = new Map([...nodes.current].map(([id, element]) => [id, element.getBoundingClientRect()]));
            }),
        [],
    );

    const drag = useMemo(() => {
        const inside = (rect, x, y) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
        const snapshot = () => new Map([...nodes.current].map(([id, element]) => [id, element.getBoundingClientRect()]));
        const locate = (columns, id) => {
            for (let column = 0; column < columns.length; column++) {
                const row = columns[column].findIndex((section) => section.id === id);
                if (row >= 0) return { column, row };
            }
            return null;
        };
        const commit = (next) => {
            flipRects.current = snapshot();
            setTabLayout(featureId, next);
        };
        let frame = 0;
        const place = () => {
            const current = dragRef.current;
            const element = current && nodes.current.get(current.id);
            const container = contentRef.current;
            if (!element || !container) return;
            const box = container.getBoundingClientRect();
            const w = element.offsetWidth;
            const h = element.offsetHeight;
            const radians = (current.rot * Math.PI) / 180;
            const cos = Math.cos(radians);
            const sin = Math.sin(radians);
            let minX = Infinity;
            let maxX = -Infinity;
            let minY = Infinity;
            let maxY = -Infinity;
            for (const [px, py] of [[0, 0], [w, 0], [0, h], [w, h]]) {
                const ox = px - current.grabX;
                const oy = py - current.grabY;
                const x = current.grabX + current.scale * (cos * ox - sin * oy);
                const y = current.grabY + current.scale * (sin * ox + cos * oy);
                minX = Math.min(minX, x);
                maxX = Math.max(maxX, x);
                minY = Math.min(minY, y);
                maxY = Math.max(maxY, y);
            }
            const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
            const dx = clamp(
                current.cx - box.left - current.grabX - element.offsetLeft,
                -(element.offsetLeft + minX),
                container.offsetWidth - (element.offsetLeft + maxX),
            );
            const dy = clamp(
                current.cy - box.top - current.grabY - element.offsetTop,
                -(element.offsetTop + minY),
                container.offsetHeight - (element.offsetTop + maxY),
            );
            element.style.transform = `translate(${dx}px, ${dy}px) rotate(${current.rot}deg) scale(${current.scale})`;
        };
        const tick = (now) => {
            const current = dragRef.current;
            if (!current?.active) {
                frame = 0;
                return;
            }
            const dt = Math.min(0.05, (now - current.last) / 1000);
            current.last = now;
            const follow = 1 - Math.exp(-dt * 20);
            current.cx += (current.x - current.cx) * follow;
            current.cy += (current.y - current.cy) * follow;
            const tilt = Math.max(-12, Math.min(12, (current.x - current.cx) * 0.28));
            current.rot += (tilt - current.rot) * (1 - Math.exp(-dt * 12));
            current.scale += (1.04 - current.scale) * (1 - Math.exp(-dt * 16));
            place();
            frame = requestAnimationFrame(tick);
        };
        const canMove = (id) =>
            canEditRef.current && arrangedRef.current.flat().some((section) => section.id === id && section.editable !== false);
        const swap = (a, b) => {
            if (!canMove(a) || !canMove(b)) return;
            const columns = arrangedRef.current.map((column) => [...column]);
            const from = locate(columns, a);
            const to = locate(columns, b);
            if (!from || !to) return;
            const moved = columns[from.column][from.row];
            columns[from.column][from.row] = columns[to.column][to.row];
            columns[to.column][to.row] = moved;
            commit(columns);
        };
        const directions = (id) => {
            if (!canMove(id)) return [];
            const columns = arrangedRef.current;
            const at = locate(columns, id);
            if (!at) return [];
            const out = [];
            if (at.column > 0) out.push("left");
            if (at.column < columns.length - 1) out.push("right");
            if (at.row > 0) out.push("up");
            if (at.row < columns[at.column].length - 1) out.push("down");
            return out;
        };
        const move = (id, direction) => {
            if (!canMove(id)) return;
            const columns = arrangedRef.current.map((column) => [...column]);
            const at = locate(columns, id);
            if (!at) return;
            if (direction === "up" || direction === "down") {
                const other = at.row + (direction === "up" ? -1 : 1);
                if (other < 0 || other >= columns[at.column].length) return;
                [columns[at.column][at.row], columns[at.column][other]] = [columns[at.column][other], columns[at.column][at.row]];
            } else {
                const target = at.column + (direction === "left" ? -1 : 1);
                if (target < 0 || target >= columns.length) return;
                const [section] = columns[at.column].splice(at.row, 1);
                columns[target].splice(Math.min(at.row, columns[target].length), 0, section);
            }
            commit(columns);
        };
        const onMove = (event) => {
            const current = dragRef.current;
            if (!current || event.pointerId !== current.pointerId) return;
            current.x = event.clientX;
            current.y = event.clientY;
            if (!current.active) {
                if (Math.hypot(current.x - current.startX, current.y - current.startY) < 5) return;
                current.active = true;
                document.documentElement.dataset.cursor = "grabbing";
                document.dispatchEvent(new CustomEvent("noxium-cursor"));
                clearTimeout(settleTimer.current);
                setDraggingId(current.id);
                setLiftedId(current.id);
                const element = nodes.current.get(current.id);
                if (element) {
                    element.style.transition = "none";
                    element.style.transformOrigin = `${current.grabX}px ${current.grabY}px`;
                }
                current.cx = current.x;
                current.cy = current.y;
                current.last = performance.now();
                place();
                cancelAnimationFrame(frame);
                frame = requestAnimationFrame(tick);
            }
            const body = bodyRef.current;
            if (body) {
                const box = body.getBoundingClientRect();
                if (current.y < box.top + 28) body.scrollTop -= 10;
                else if (current.y > box.bottom - 28) body.scrollTop += 10;
            }
            place();
            if (current.blocked) {
                const blocked = nodes.current.get(current.blocked);
                if (!blocked || !inside(blocked.getBoundingClientRect(), current.x, current.y)) current.blocked = null;
            }
            const hit = [...nodes.current].find(([id, element]) => id !== current.id && inside(element.getBoundingClientRect(), current.x, current.y));
            if (!hit || hit[0] === current.blocked) return;
            current.blocked = hit[0];
            swap(current.id, hit[0]);
        };
        const stop = () => {
            cancelAnimationFrame(frame);
            frame = 0;
            if (document.documentElement.dataset.cursor === "grabbing") {
                delete document.documentElement.dataset.cursor;
                document.dispatchEvent(new CustomEvent("noxium-cursor"));
            }
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onUp);
        };
        const onUp = (event) => {
            const current = dragRef.current;
            if (!current || event.pointerId !== current.pointerId) return;
            stop();
            dragRef.current = null;
            if (!current.active) return;
            setLiftedId(null);
            const element = nodes.current.get(current.id);
            if (element) {
                element.style.transition = settleTransition;
                element.style.transform = "";
            }
            settleTimer.current = setTimeout(() => {
                setDraggingId(null);
                if (element) element.style.transformOrigin = "";
            }, 260);
        };
        const start = (event, id) => {
            if (!canMove(id) || event.button !== 0 || dragRef.current || event.target.closest("[data-bind-pill]")) return;
            const element = nodes.current.get(id);
            if (!element) return;
            event.preventDefault();
            event.stopPropagation();
            const rect = element.getBoundingClientRect();
            dragRef.current = {
                id,
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                x: event.clientX,
                y: event.clientY,
                grabX: event.clientX - rect.left,
                grabY: event.clientY - rect.top,
                cx: event.clientX,
                cy: event.clientY,
                rot: 0,
                scale: 1,
                last: 0,
                active: false,
                blocked: null,
            };
            window.addEventListener("pointermove", onMove);
            window.addEventListener("pointerup", onUp);
            window.addEventListener("pointercancel", onUp);
        };
        return { start, stop, place, move, directions };
    }, [featureId]);

    useEffect(() => () => {
        drag.stop();
        clearTimeout(settleTimer.current);
    }, [drag]);

    useLayoutEffect(() => {
        const before = flipRects.current;
        if (!before) return;
        flipRects.current = null;
        const dragged = dragRef.current?.active ? dragRef.current.id : null;
        const moving = [];
        nodes.current.forEach((element, id) => {
            if (id === dragged) return;
            element.style.transition = "none";
            element.style.transform = "";
            moving.push([element, before.get(id)]);
        });
        const deltas = moving
            .map(([element, old]) => {
                if (!old) return null;
                const now = element.getBoundingClientRect();
                return [element, old.left - now.left, old.top - now.top];
            })
            .filter((entry) => entry && (entry[1] !== 0 || entry[2] !== 0));
        deltas.forEach(([element, dx, dy]) => {
            element.style.transform = `translate(${dx}px, ${dy}px)`;
        });
        if (deltas.length) void bodyRef.current?.offsetWidth;
        deltas.forEach(([element]) => {
            element.style.transition = slideTransition;
            element.style.transform = "";
        });
        if (dragged) drag.place();
    }, [arranged, drag]);

    const openToggleMenu = (event, { on, group, hasBind, toggle, resetTargets }) => {
        event.preventDefault();
        event.stopPropagation();
        const items = [];
        if (hasBind) items.push({ label: "Edit Bind", onSelect: () => setCapturing(group) });
        if (resetTargets.length) items.push({ label: "Restore Default", onSelect: () => onRestoreDefaults?.(resetTargets) });
        items.push({ label: on ? "Disable" : "Enable", onSelect: toggle });
        setMenu({ id: ++menuId.current, x: event.clientX, y: event.clientY, items });
    };

    const openResetMenu = (event, item) => {
        const resetTargets = apiDefaultTargets(item);
        const onReset = resetTargets.length
            ? () => onRestoreDefaults?.(resetTargets)
            : item.value !== undefined
              ? () => write(item, item.value)
              : null;
        if (!onReset) return;
        event.preventDefault();
        event.stopPropagation();
        setMenu({
            id: ++menuId.current,
            x: event.clientX,
            y: event.clientY,
            items: [{ label: "Restore Default", onSelect: onReset }],
        });
    };

    const openMoveMenu = (event, section) => {
        if (!canEdit || section.editable === false) return;
        event.preventDefault();
        event.stopPropagation();
        const items = drag.directions(section.id).map((direction) => ({
            label: `Move ${direction[0].toUpperCase()}${direction.slice(1)}`,
            onSelect: () => drag.move(section.id, direction),
        }));
        if (items.length) setMenu({ id: ++menuId.current, x: event.clientX, y: event.clientY, items });
    };

    const ctx = {
        editing: activeEditing,
        binds,
        capturing,
        startCapture: setCapturing,
        cancelCapture: () => setCapturing(null),
        commitBind: (group, next) => {
            setCapturing(null);
            onBind?.(group, next);
        },
        openToggleMenu,
        openResetMenu,
    };

    useLayoutEffect(() => {
        const body = bodyRef.current;
        if (!body) return;
        const update = () => {
            const natural = body.scrollHeight - (spacerRef.current?.offsetHeight ?? 0);
            const needsScroll = natural > body.clientHeight + 1;
            setScrollable(needsScroll);
            setFade(needsScroll && body.scrollHeight - body.scrollTop - body.clientHeight > 2);
        };
        update();
        body.addEventListener("scroll", update, { passive: true });
        const observer = new ResizeObserver(update);
        observer.observe(body);
        if (contentRef.current) observer.observe(contentRef.current);
        return () => {
            body.removeEventListener("scroll", update);
            observer.disconnect();
        };
    }, [featureId, scrollable]);
    const fadeSize = useRef(0);
    useEffect(() => {
        const body = bodyRef.current;
        if (!body) return;
        const from = fadeSize.current;
        const to = fade ? fadeHeight : 0;
        if (from === to) return;
        const started = performance.now();
        let frame = 0;
        const tick = (now) => {
            const t = Math.min(1, (now - started) / fadeDuration);
            const eased = 1 - Math.pow(1 - t, 3);
            fadeSize.current = from + (to - from) * eased;
            body.style.setProperty("--fade-bottom", `${fadeSize.current}px`);
            if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [fade]);

    const focusNonce = focus && focus.tabId === featureId ? focus.nonce : null;
    const handledFocus = useRef(null);
    useEffect(() => {
        if (focusNonce == null || handledFocus.current === focusNonce) return;
        const timer = setTimeout(() => {
            handledFocus.current = focusNonce;
            const find = (id) => (id ? bodyRef.current?.querySelector(`[data-feature="${id}"]`) : null);
            let target = find(focus.featureId);
            if (!target || target.closest("[inert]")) target = find(focus.parentId);
            if (!target || target.closest("[inert]")) return;
            centerInScroller(target);
            flashElement(target);
        }, focusDelay);
        return () => clearTimeout(timer);
    }, [focusNonce]);

    const keyOf = (item) => `${featureId}.${item.id}`;
    const read = (item) => {
        const stored = values[keyOf(item)];
        if (stored !== undefined) return stored;
        switch (item.kind) {
            case "slider":
            case "dropdown":
            case "color":
            case "number":
                return item.value;
            case "text":
                return item.value ?? "";
            case "list":
                return item.value ?? [];
            default:
                return item.on ?? false;
        }
    };
    const flatten = (sections) =>
        sections.flatMap((section) => [section, ...(section.alt ? [section.alt] : []), ...flatten(section.sections ?? section.children ?? [])]);
    const everyItem = feature ? flatten(feature.columns.flat()) : [];
    const flag = (id) => {
        const item = everyItem.find((other) => other.id === id);
        return item ? Boolean(read(item)) : false;
    };
    const setById = (id, value) => {
        const other = everyItem.find((entry) => entry.id === id);
        if (other) onValueChange?.(keyOf(other), value);
    };
    const write = (item, next) => {
        if (item.validate && !item.validate(next)) return;
        onValueChange?.(keyOf(item), next);
        item.sync?.(next, flag).forEach(([id, value]) => onValueChange?.(`${featureId}.${id}`, value));
        const event = next ? "on" : "off";
        for (const rule of item.rules ?? []) {
            if ((rule.when ?? "on") !== event) continue;
            for (const id of rule.on ?? []) setById(id, true);
            for (const id of rule.off ?? []) setById(id, false);
        }
        if (next !== true) return;
        everyItem.forEach((other) => {
            if (other.id === item.id) return;
            if (item.conflicts?.includes(other.id) || other.conflicts?.includes(item.id)) onValueChange?.(keyOf(other), false);
        });
    };

    let content = null;
    if (feature) {
        const count = columnCountFor(width, arranged.length);
        const columns = regroup(arranged, count);
        const tracks = count === arranged.length && feature.template ? feature.template.split(" ") : Array(count).fill(fill);
        const order = new Map(columns.flat().map((section, index) => [section.id, index]));

        content = (
            <div
                key={featureId}
                ref={contentRef}
                className="tab-layout-in relative grid min-h-full content-start gap-x-3"
                style={{ gridTemplateColumns: tracks.join(" var(--divider-height) ") }}
            >
                {columns.map((column, index) => (
                    <Fragment key={index}>
                        {index > 0 && <div className="self-stretch rounded-full bg-divider" style={{ width: "var(--divider-height)" }} />}
                        <div className="flex min-h-0 min-w-0 flex-col gap-2.5">
                            {column.map((section, position) => {
                                const sectionEditable = canEdit && section.editable !== false;
                                return (
                                    <Fragment key={section.id}>
                                        {position > 0 && <Divider className="w-full" />}
                                        <div
                                            ref={(element) => {
                                                if (element) nodes.current.set(section.id, element);
                                                else nodes.current.delete(section.id);
                                            }}
                                            data-section={section.id}
                                            onPointerDownCapture={activeEditing && sectionEditable ? (event) => drag.start(event, section.id) : undefined}
                                            onMouseDownCapture={activeEditing && sectionEditable ? swallow : undefined}
                                            onClickCapture={activeEditing && sectionEditable ? swallow : undefined}
                                            onContextMenu={sectionEditable ? (event) => openMoveMenu(event, section) : undefined}
                                            className={`relative flex min-w-0 shrink-0 flex-col rounded-lg ${
                                                stroke.mounted && sectionEditable
                                                    ? `outline-2 outline-dashed outline-offset-2 outline-stroke ${activeEditing ? "cursor-grab edit-stroke-in" : "edit-stroke-out"}`
                                                    : ""
                                            } ${draggingId === section.id ? "z-30 cursor-grabbing" : ""}`}
                                            style={stroke.mounted && sectionEditable ? { animationDelay: `${Math.min(order.get(section.id) * 35, 280)}ms` } : undefined}
                                        >
                                            <span
                                                className={`pointer-events-none absolute inset-0 -z-10 rounded-lg bg-toolbar shadow-[0_12px_32px_rgba(0,0,0,0.5)] transition-opacity duration-250 ease-slow ${
                                                    liftedId === section.id ? "opacity-100" : "opacity-0"
                                                }`}
                                            />
                                            <Section section={section} read={read} write={write} onAction={onAction} flag={flag} ctx={ctx} />
                                        </div>
                                    </Fragment>
                                );
                            })}
                        </div>
                    </Fragment>
                ))}
            </div>
        );
    }

    return (
        <>
            <div
                ref={bodyRef}
                className="scroll-fade min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2.5 pb-2.5 pt-2 scrollbar-none [&::-webkit-scrollbar]:hidden"
            >
                {content}
                {scrollable && <div ref={spacerRef} aria-hidden="true" className="h-7 shrink-0" />}
            </div>
            {menu && (
                <ContextMenu
                    key={menu.id}
                    menu={menu}
                    onClose={() => setMenu((current) => (current?.id === menu.id ? null : current))}
                />
            )}
        </>
    );
}
