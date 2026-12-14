import { useLayoutEffect, useRef, useState } from "react";
import { resolveToken, isTokenGradient, isGradient } from "../utils/themeTokens";
import { IconCheck, IconPencil, IconRadiusBottomRight, IconX } from "@tabler/icons-react";
import { Button } from "./Button";
import { Divider } from "./Divider";
import { FeatureGrid } from "./FeatureGrid";
import { SwapTitle } from "./SwapTitle";

const panelWidth = 512;
const panelHeight = 320;
const previewValues = { "nav-combat.hitboxExpander": true };
const previewLayout = [["aimbotGroup", "whitelistGroup"], ["hitboxGroup", "triggerbotGroup"]];

export function ThemePreview({ fitWidth = false, interactive = false, tokens = {}, bg, stroke, author, name }) {
    const ref = useRef(null);
    const [box, setBox] = useState({ width: 0, height: 0 });
    const [values, setValues] = useState(previewValues);

    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        const measure = () => setBox({ width: element.clientWidth, height: element.clientHeight });
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const scale = Math.min(1, box.width ? box.width / panelWidth : 1, !fitWidth && box.height ? box.height / panelHeight : 1);
    const left = Math.max(0, (box.width - panelWidth * scale) / 2);
    const top = fitWidth ? 0 : Math.max(0, (box.height - panelHeight * scale) / 2);

    const asLayer = (v) => {
        const value = resolveToken(v, tokens);
        if (isGradient(value) || value?.startsWith("var(--background-image-") || value?.startsWith("var(--gradient-")) return value;
        return `linear-gradient(${value}, ${value})`;
    };
    const strokeGradient = isGradient(stroke) || isTokenGradient(stroke, tokens);
    const sectionStyle = { ...tokens };
    if (bg) sectionStyle.backgroundImage = asLayer(bg);
    if (stroke && !strokeGradient) sectionStyle.borderColor = resolveToken(stroke, tokens);
    if (strokeGradient) {
        sectionStyle.borderColor = "transparent";
        sectionStyle.overflow = "visible";
    }

    return (
        <div
            ref={ref}
            className={`relative w-full ${fitWidth ? "" : "min-h-0 flex-1"}`}
            style={fitWidth ? { height: panelHeight * scale } : undefined}
        >
            <div className="absolute" style={{ left, top, width: panelWidth, height: panelHeight, transformOrigin: "top left", transform: `scale(${scale})` }}>
                <section
                    inert={!interactive || undefined}
                    className={`panel-in relative flex h-full w-full select-none flex-col overflow-hidden rounded-2xl border-3 border-stroke bg-toolbar shadow-[0_2px_8px_1px_rgba(0,0,0,0.27)] ${strokeGradient ? "preview-ring" : ""}`}
                    style={{ ...sectionStyle, ...(strokeGradient ? { "--preview-stroke": resolveToken(stroke, tokens) } : {}) }}
                >
                    {strokeGradient && (
                        <style>
                            {`.preview-ring::after { content: ""; position: absolute; inset: -3px; z-index: 1; box-sizing: border-box; padding: 3px; border-radius: inherit; pointer-events: none; background: var(--preview-stroke); background-origin: border-box; background-clip: border-box; -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }`}
                        </style>
                    )}
                    <header className="flex h-10 shrink-0 items-center gap-1.5 px-2">
                        <div className="min-w-0 flex-1 px-1 font-medium text-text-white">
                            <SwapTitle category="external" title="combat" />
                        </div>
                        <span className="rounded-md border-2 border-transparent p-0.5 text-text-white/60">
                            <IconX strokeWidth={2} className="size-5.5" />
                        </span>
                    </header>
                    <Divider className="w-[calc(95%+5.7px)]" />
                    <FeatureGrid
                        featureId="nav-combat"
                        values={interactive ? values : previewValues}
                        onValueChange={interactive ? (id, value) => setValues((current) => ({ ...current, [id]: value })) : undefined}
                        layout={previewLayout}
                        editable={false}
                    />
                    <div className="edit-controls" data-phase="idle">
                        <Button className="edit-btn edit-primary h-7 p-0!" tabIndex={-1}>
                            <span className="edit-button-content">
                                <span className="edit-icon-stack">
                                    <IconPencil strokeWidth={2} className="edit-icon edit-icon-from size-4" />
                                    <IconCheck strokeWidth={2} className="edit-icon edit-icon-to size-4" />
                                </span>
                                <span className="edit-text edit-text-from">Edit</span>
                                <span className="edit-text edit-text-to">Done</span>
                            </span>
                        </Button>
                    </div>
                    <span className="absolute bottom-1 right-1 z-10 grid size-7 place-items-center rounded-md text-text-white/50">
                        <IconRadiusBottomRight strokeWidth={2} className="size-5.5" />
                    </span>
                </section>
            </div>
            {name && (
                <div className="absolute bottom-0 right-1.5 z-10 text-[.75rem] font-medium text-text-white/40">
                    {name.toLowerCase()}
                    {author && author.toLowerCase() !== "noxium" && ` | @${author.toLowerCase()}`}
                </div>
            )}
        </div>
    );
}
