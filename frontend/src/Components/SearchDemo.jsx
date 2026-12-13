import { useLayoutEffect, useRef, useState } from "react";
import { IconSearch } from "@tabler/icons-react";
import { searchEntries, searchIndex } from "../utils/searchIndex";
import { Divider } from "./Divider";

const collapsedHeight = 60;
const expandedChrome = 59;
const rowHeight = 56;
const rowGap = 10;
const maxResults = 5;
const minWidth = 320;
const grabWidth = 12;

export function SearchDemo() {
    const outerRef = useRef(null);
    const dragRef = useRef(null);
    const [available, setAvailable] = useState(0);
    const [requested, setRequested] = useState(null);
    const [query, setQuery] = useState("");
    const [highlighted, setHighlighted] = useState(0);

    useLayoutEffect(() => {
        const element = outerRef.current;
        if (!element) return;
        const measure = () => setAvailable(element.clientWidth);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const width = available ? Math.min(requested ?? available, available) : undefined;
    const expanded = query.trim().length > 0;
    const results = expanded ? searchEntries(searchIndex, query, maxResults) : [];
    const active = Math.min(highlighted, Math.max(0, results.length - 1));
    const rows = Math.max(1, results.length);
    const height = expanded
        ? `calc(${expandedChrome}px + var(--divider-height) + ${rows} * ${rowHeight}px + ${rows - 1} * ${rowGap}px)`
        : `${collapsedHeight}px`;

    const onKeyDown = (event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        if (!results.length) return;
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setHighlighted((active + step + results.length) % results.length);
    };

    const startResize = (side) => (event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = { side, startX: event.clientX, startWidth: width ?? available };
    };

    const moveResize = (event) => {
        const drag = dragRef.current;
        if (!drag) return;
        const next = drag.startWidth + drag.side * 2 * (event.clientX - drag.startX);
        setRequested(Math.round(Math.max(Math.min(minWidth, available), Math.min(available, next))));
    };

    const endResize = () => {
        dragRef.current = null;
    };

    return (
        <div ref={outerRef} className="w-full">
            <div className="relative mx-auto" style={{ width }}>
                <div
                    data-solid
                    className="flex flex-col overflow-hidden rounded-2xl border-2 border-stroke bg-toolbar shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
                    style={{ height, transition: "height 250ms var(--ease-slow)" }}
                >
                    <div
                        className="flex shrink-0 items-start gap-1.5 px-3 transition-[height,padding] duration-250 ease-slow"
                        style={{ height: expanded ? 38 : 56, paddingTop: expanded ? 13 : 18 }}
                    >
                        <IconSearch
                            strokeWidth={2}
                            className={`size-5 shrink-0 transition-colors duration-250 ease-slow ${expanded ? "text-text-white" : "text-text-white/60"}`}
                        />
                        <input
                            value={query}
                            onChange={(event) => {
                                setQuery(event.target.value);
                                setHighlighted(0);
                            }}
                            onKeyDown={onKeyDown}
                            placeholder="search..."
                            spellCheck={false}
                            autoComplete="off"
                            className="h-5 min-w-0 flex-1 bg-transparent p-0 text-lg leading-5 text-text-white caret-text-white outline-none placeholder:text-text-white/60"
                        />
                    </div>
                    {expanded && (
                        <div className="tab-layout-in flex flex-col">
                            <Divider className="w-[calc(100%-1.5rem)]" />
                            <div className="flex flex-col gap-2.5 px-3 pb-3 pt-1.25">
                                {results.length ? (
                                    results.map((entry, index) => {
                                        const Icon = entry.icon;
                                        const selected = index === active;
                                        return (
                                            <div
                                                key={entry.key}
                                                onMouseEnter={() => setHighlighted(index)}
                                                className={`flex h-14 shrink-0 items-center gap-3 rounded-[0.875rem] border px-4 text-left text-[15px] transition-colors duration-175 ease-slow ${
                                                    selected
                                                        ? "border-[#3b82f6]/70 bg-[#2563eb]/22 text-text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]"
                                                        : "border-transparent text-text-white/70"
                                                }`}
                                            >
                                                <Icon strokeWidth={2} className="size-5 shrink-0 opacity-60" />
                                                <span className="min-w-0 truncate">{entry.label.toLowerCase()}</span>
                                                {entry.path.length > 0 && (
                                                    <span
                                                        className={`ml-auto max-w-[45%] shrink-0 truncate pl-3 text-xs transition-colors duration-175 ease-slow ${
                                                            selected ? "text-text-white/60" : "text-text-white/40"
                                                        }`}
                                                    >
                                                        {entry.path.join(" › ").toLowerCase()}
                                                    </span>
                                                )}
                                            </div>
                                        );
                                    })
                                ) : (
                                    <div className="flex h-14 items-center px-4 text-[15px] text-text-white/60">no results</div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
                <div
                    data-solid
                    onPointerDown={startResize(-1)}
                    onPointerMove={moveResize}
                    onPointerUp={endResize}
                    onPointerCancel={endResize}
                    className="absolute inset-y-0 z-10 cursor-ew-resize touch-none"
                    style={{ left: -grabWidth / 2, width: grabWidth }}
                />
                <div
                    data-solid
                    onPointerDown={startResize(1)}
                    onPointerMove={moveResize}
                    onPointerUp={endResize}
                    onPointerCancel={endResize}
                    className="absolute inset-y-0 z-10 cursor-ew-resize touch-none"
                    style={{ right: -grabWidth / 2, width: grabWidth }}
                />
            </div>
        </div>
    );
}
