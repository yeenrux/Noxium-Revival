import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { IconArrowBack } from "@tabler/icons-react";
import { notify } from "../utils/notifications";
import { applyThemeTokens, applyActiveTheme, reapplyActiveTheme, resolveToken, isTokenGradient, isGradient } from "../utils/themeTokens";
import { setSetting, getSetting } from "../utils/layoutStore";
import { Divider } from "./Divider";
import { Dropdown } from "./Dropdown";
import { Modal } from "./Modal";
import { SwapTitle } from "./SwapTitle";
import { Stack, clearComponentOverrides } from "./FeatureGrid";
import { exportComponentStyles, loadComponentStyles } from "../utils/componentStyles";
import { TextField } from "./TextField";
import { ThemePreview } from "./ThemePreview";
import { colorsGallery, colorsSection, componentPreviewSection, componentPropertiesSection, makeComponentsSection, makeManagerSections } from "../utils/features";

const noop = () => {};

const withStyles = (components) => {
    const next = { ...(components ?? {}) };
    const styles = exportComponentStyles();
    if (styles.length) next.styles = styles;
    else delete next.styles;
    return next;
};
const stubs = { read: () => undefined, write: noop, flag: () => false, ctx: { binds: {}, openToggleMenu: noop, openResetMenu: noop } };

const width = 512 * 3;
const height = 320 * 2;
const deselectDelay = 350;
const hideDuration = 250;

const isReservedAuthor = (author) => String(author ?? "").trim().toLowerCase() === "noxium";

const rejectReservedAuthor = () => notify({ title: "reserved author name", message: "noxium is a reserved author name", error: true });

export function ManagerWindow({ open, onClose, onAction }) {
    const [mounted, setMounted] = useState(open);
    const [selected, setSelected] = useState(null);
    const [hidden, setHidden] = useState(false);
    const [closing, setClosing] = useState(false);
    const [componentsTab, setComponentsTab] = useState("components");
    const [previewTab, setPreviewTab] = useState("preview");
    const [selectedComponent, setSelectedComponent] = useState(null);
    const [selectedElement, setSelectedElement] = useState(null);
    const [componentQuery, setComponentQuery] = useState("");
    const [tokenOverrides, setTokenOverrides] = useState({});
    const [baseTokens, setBaseTokens] = useState({});
    const [loadedTheme, setLoadedTheme] = useState(null);
    const [themeName, setThemeName] = useState("");
    const [themeAuthor, setThemeAuthor] = useState("");
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
    const [confirmExitModal, setConfirmExitModal] = useState(false);
    const [confirmDeleteModal, setConfirmDeleteModal] = useState(false);
    const [deletingIdentifier, setDeletingIdentifier] = useState(null);
    const [windowPaint, setWindowPaint] = useState({});
    const [themes, setThemes] = useState([]);
    const [previewTokens, setPreviewTokens] = useState({});
    const [previewPaint, setPreviewPaint] = useState({});
    const [previewAuthor, setPreviewAuthor] = useState("");
    const [previewName, setPreviewName] = useState("");
    const [newThemeModal, setNewThemeModal] = useState(false);
    const [newThemeName, setNewThemeName] = useState("");
    const [newThemeAuthor, setNewThemeAuthor] = useState("");
    const [newThemeType, setNewThemeType] = useState("dark");
    const [disableTabDots, setDisableTabDots] = useState(() => getSetting("themeTabDots") ?? true);
    const [disableManagerDots, setDisableManagerDots] = useState(() => getSetting("themeDots") ?? false);

    const lastClick = useRef({ id: null, at: 0 });
    const themePicker = useRef(null);
    const hideTimer = useRef(null);
    const editingIdentifierRef = useRef(null);
    const exitingEditorRef = useRef(false);

    const refreshThemes = () => {
        invoke("list_themes")
            .then(setThemes)
            .catch(() => setThemes([]));
    };

    const hidePanels = () => {
        if (closing || !selected) return;
        setClosing(true);
        setHasUnsavedChanges(false);
        const identifier = selected.replace("manager-", "");
        editingIdentifierRef.current = identifier;
        invoke("load_theme", { identifier })
            .then((raw) => {
                try {
                    const theme = JSON.parse(raw.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, ""));
                    setLoadedTheme(theme);
                    loadComponentStyles(theme.components?.styles);
                    setThemeName(theme.name || "Unnamed");
                    setThemeAuthor(theme.author || "");
                    const base = {};
                    for (const [k, v] of Object.entries(theme.colors ?? {})) base[`--color-${k}`] = v;
                    for (const [k, v] of Object.entries(theme.gradients ?? {})) base[`--background-image-${k}`] = v;
                    setBaseTokens(base);
                    const merged = { ...base };
                    for (const [k, v] of Object.entries(theme.overrides?.colors ?? {})) merged[`--color-${k}`] = v;
                    for (const [k, v] of Object.entries(theme.overrides?.gradients ?? {})) merged[`--background-image-${k}`] = v;
                    setTokenOverrides(merged);
                    const bg = theme.components?.background?.background;
                    const stroke = theme.components?.background?.border;
                    setWindowPaint({ ...(bg ? { bg } : {}), ...(stroke ? { stroke } : {}) });

                    const tokens = {};
                    for (const [name, value] of Object.entries(theme.colors ?? {})) tokens[`--color-${name}`] = value;
                    for (const [name, value] of Object.entries(theme.gradients ?? {})) tokens[`--background-image-${name}`] = value;
                    for (const [name, value] of Object.entries(theme.overrides?.colors ?? {})) tokens[`--color-${name}`] = value;
                    for (const [name, value] of Object.entries(theme.overrides?.gradients ?? {})) tokens[`--background-image-${name}`] = value;
                    applyActiveTheme(tokens);

                    document.querySelectorAll("style[data-active-theme-window]").forEach((s) => s.remove());
                    const windowRules = [];
                    const tabRules = [];
                    let ring = "";
                    const asLayer = (v) => {
                        const value = resolveToken(v);
                        if (isGradient(value) || value?.startsWith("var(--background-image-")) return value;
                        return `linear-gradient(${value}, ${value})`;
                    };
                    const strokeGradient = isGradient(stroke) || isTokenGradient(stroke);
                    if (bg) tabRules.push(`background-image: ${asLayer(bg)} !important;`);
                    if (strokeGradient) {
                        const strokeVal = resolveToken(stroke);
                        windowRules.push("border-color: transparent !important;");
                        windowRules.push("overflow: visible !important;");
                        ring = `[data-window][data-window]::after { content: ""; position: absolute; inset: calc(var(--window-border, 2px) * -1); z-index: 1; box-sizing: border-box; padding: var(--window-border, 2px); border-radius: inherit; pointer-events: none; background: ${strokeVal}; background-origin: border-box; background-clip: border-box; -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }`;
                        if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
                    } else {
                        if (stroke) windowRules.push(`border-color: ${resolveToken(stroke)} !important;`);
                        if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
                    }
                    if (windowRules.length || tabRules.length) {
                        const style = document.createElement("style");
                        style.dataset.activeThemeWindow = "";
                        const windowCss = windowRules.length ? `[data-window][data-window] { ${windowRules.join(" ")} } ${ring}` : "";
                        const tabCss = tabRules.length ? `[data-tab-shell] { ${tabRules.join(" ")} }` : "";
                        style.textContent = `${windowCss} ${tabCss}`;
                        document.head.appendChild(style);
                    }

                } catch (err) {
                    setLoadedTheme(null);
                    setThemeName("");
                    setThemeAuthor("");
                    setBaseTokens({});
                    setTokenOverrides({});
                    setWindowPaint({});
                }
            })
            .catch((err) => {
                notify({ title: "could not load theme", message: String(err), error: true });
                setLoadedTheme(null);
                setThemeName("");
                setThemeAuthor("");
                setBaseTokens({});
                setTokenOverrides({});
                setWindowPaint({});
            });
        hideTimer.current = setTimeout(() => setHidden(true), hideDuration);
    };

    const selectProject = (project) => {
        if (closing) return;
        const now = performance.now();
        const last = lastClick.current;
        lastClick.current = { id: project.id, at: now };
        if (last.id === project.id && now - last.at < deselectDelay) {
            if (!project.locked) hidePanels();
            return;
        }
        const newSelection = project.id === selected ? null : project.id;
        setSelected(newSelection);
        if (newSelection) {
            const identifier = newSelection.replace("manager-", "");
            invoke("load_theme", { identifier })
                .then((raw) => {
                    try {
                        const theme = JSON.parse(raw.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, ""));
                        const tokens = {};
                        for (const [k, v] of Object.entries(theme.colors ?? {})) tokens[`--color-${k}`] = v;
                        for (const [k, v] of Object.entries(theme.gradients ?? {})) tokens[`--background-image-${k}`] = v;
                        for (const [k, v] of Object.entries(theme.overrides?.colors ?? {})) tokens[`--color-${k}`] = v;
                        for (const [k, v] of Object.entries(theme.overrides?.gradients ?? {})) tokens[`--background-image-${k}`] = v;
                        setPreviewTokens(tokens);
                        const previewBg = theme.components?.background?.background;
                        const previewStroke = theme.components?.background?.border;
                        setPreviewPaint({ ...(previewBg ? { bg: previewBg } : {}), ...(previewStroke ? { stroke: previewStroke } : {}) });
                        setPreviewAuthor(theme.author || "unknown");
                        setPreviewName(theme.name || "unnamed");
                    } catch (err) {
                        console.error("preview theme parse failed:", err);
                        setPreviewTokens({});
                        setPreviewPaint({});
                        setPreviewAuthor("");
                        setPreviewName("");
                    }
                })
                .catch((err) => {
                    console.error("preview theme load failed:", err);
                    notify({ title: "could not load theme", message: String(err), error: true });
                    setPreviewTokens({});
                    setPreviewPaint({});
                    setPreviewAuthor("");
                    setPreviewName("");
                });
        } else {
            setPreviewTokens({});
            setPreviewPaint({});
            setPreviewAuthor("");
            setPreviewName("");
        }
    };

    const handleThemeFile = async (event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!file) return;

        try {
            const contents = await file.text();
            const theme = JSON.parse(contents.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, ""));
            
            if (!theme.name) throw new Error("theme must have a name");

            const identifier = await invoke("create_theme", { 
                name: theme.name, 
                author: theme.author || "unknown", 
                themeType: theme.type || "dark" 
            });

            await invoke("save_theme", { 
                identifier, 
                contents: JSON.stringify({ ...theme, identifier }, null, 4) 
            });

            refreshThemes();
            setPreviewName(theme.name);
            setPreviewAuthor(theme.author || "unknown");
            notify({ title: "theme imported", message: `successfully imported ${theme.name}` });
        } catch (err) {
            notify({ title: "import failed", message: String(err), error: true });
        }
    };

    const handleAction = (id) => {
        if (id === "newTheme") {
            setNewThemeName("");
            setNewThemeAuthor("");
            setNewThemeType("dark");
            setNewThemeModal(true);
            return;
        }
        if (id === "importTheme") {
            themePicker.current?.click();
            return;
        }
        if (id === "themeTabDots") {
            const newValue = !disableTabDots;
            setDisableTabDots(newValue);
            setSetting("themeTabDots", newValue);
            return;
        }
        if (id === "themeDots") {
            const newValue = !disableManagerDots;
            setDisableManagerDots(newValue);
            setSetting("themeDots", newValue);
            return;
        }
        if (id.endsWith("-delete")) {
            const identifier = id.replace(/^manager-/, "").replace(/-delete$/, "");
            setDeletingIdentifier(identifier);
            setConfirmDeleteModal(true);
            return;
        }
        if (id === "openTheme" && selected) hidePanels();
        if (id === "useTheme" && selected) {
            const identifier = selected.replace("manager-", "");
            invoke("load_theme", { identifier })
                .then((raw) => {
                    try {
                        const theme = JSON.parse(raw.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, ""));
                        const tokens = {};
                        for (const [name, value] of Object.entries(theme.colors ?? {})) tokens[`--color-${name}`] = value;
                        for (const [name, value] of Object.entries(theme.gradients ?? {})) tokens[`--background-image-${name}`] = value;
                        const overrideColors = theme.overrides?.colors ?? {};
                        const overrideGradients = theme.overrides?.gradients ?? {};
                        for (const [name, value] of Object.entries(overrideColors)) tokens[`--color-${name}`] = value;
                        for (const [name, value] of Object.entries(overrideGradients)) tokens[`--background-image-${name}`] = value;
                        const overrideCount = Object.keys(overrideColors).length + Object.keys(overrideGradients).length;
                        loadComponentStyles(theme.components?.styles);
                        applyActiveTheme(tokens);
                        
                        const bg = theme.components?.background?.background;
                        const stroke = theme.components?.background?.border;
                        const windowRules = [];
                        const tabRules = [];
                        let ring = "";
                        const asLayer = (v) => {
                            const value = resolveToken(v);
                            if (isGradient(value) || value?.startsWith("var(--background-image-")) return value;
                            return `linear-gradient(${value}, ${value})`;
                        };
                        const strokeGradient = isGradient(stroke) || isTokenGradient(stroke);

                        if (bg) {
                            tabRules.push(`background-image: ${asLayer(bg)} !important;`);
                        }

                        if (strokeGradient) {
                            const strokeVal = resolveToken(stroke);
                            windowRules.push("border-color: transparent !important;");
                            windowRules.push("overflow: visible !important;");
                            ring = `[data-window][data-window]::after { content: ""; position: absolute; inset: calc(var(--window-border, 2px) * -1); z-index: 1; box-sizing: border-box; padding: var(--window-border, 2px); border-radius: inherit; pointer-events: none; background: ${strokeVal}; background-origin: border-box; background-clip: border-box; -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }`;
                            if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
                        } else {
                            if (stroke) windowRules.push(`border-color: ${resolveToken(stroke)} !important;`);
                            if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
                        }

                        document.querySelectorAll("style[data-active-theme-window]").forEach((s) => s.remove());
                        if (windowRules.length || tabRules.length) {
                            const style = document.createElement("style");
                            style.dataset.activeThemeWindow = "";
                            const windowCss = windowRules.length ? `[data-window][data-window] { ${windowRules.join(" ")} } ${ring}` : "";
                            const tabCss = tabRules.length ? `[data-tab-shell] { ${tabRules.join(" ")} }` : "";
                            style.textContent = `${windowCss} ${tabCss}`;
                            document.head.appendChild(style);
                        }
                        
                        setSetting("activeTheme", identifier);
                        notify({ title: "theme applied", message: `${theme.name || identifier} (${overrideCount} overrides)` });
                    } catch (err) {
                        console.error("use theme parse failed:", err);
                        notify({ title: "could not apply theme", message: String(err), error: true });
                    }
                })
                .catch((err) => {
                    console.error("use theme load failed:", err);
                    notify({ title: "could not load theme", message: String(err), error: true });
                });
            return;
        }
        if (id === "saveTheme" && loadedTheme) {
            if (isReservedAuthor(themeAuthor)) {
                rejectReservedAuthor();
                return;
            }
            const identifier = selected.replace("manager-", "");
            const nameChanged = themeName !== loadedTheme.name;
            const authorChanged = themeAuthor !== loadedTheme.author;
            
            if (nameChanged || authorChanged) {
                invoke("rename_theme", { identifier, newName: themeName, newAuthor: themeAuthor })
                    .then((newIdentifier) => {
                        setSelected(`manager-${newIdentifier}`);
                        refreshThemes();
                        
                        const overrideColors = {};
                        const overrideGradients = {};
                        for (const [k, v] of Object.entries(tokenOverrides)) {
                            if (k.startsWith("--color-")) {
                                const name = k.replace("--color-", "");
                                if (baseTokens[k] !== v) overrideColors[name] = v;
                            } else if (k.startsWith("--background-image-")) {
                                const name = k.replace("--background-image-", "");
                                if (baseTokens[k] !== v) overrideGradients[name] = v;
                            }
                        }
                        const components = withStyles(loadedTheme.components);
                        if (windowPaint.bg || windowPaint.stroke) {
                            components.background = {
                                ...(windowPaint.bg ? { background: windowPaint.bg } : {}),
                                ...(windowPaint.stroke ? { border: windowPaint.stroke } : {}),
                            };
                        }
                        const theme = {
                            name: themeName,
                            author: themeAuthor,
                            identifier: newIdentifier,
                            ...(Object.keys(components).length ? { components } : {}),
                            colors: loadedTheme.colors ?? {},
                            gradients: loadedTheme.gradients ?? {},
                        };
                        if (Object.keys(overrideColors).length || Object.keys(overrideGradients).length) {
                            theme.overrides = {
                                ...(Object.keys(overrideColors).length ? { colors: overrideColors } : {}),
                                ...(Object.keys(overrideGradients).length ? { gradients: overrideGradients } : {}),
                            };
                        }
                        
                        return invoke("save_theme", { identifier: newIdentifier, contents: JSON.stringify(theme, null, 4) })
                            .then(() => {
                                setHasUnsavedChanges(false);
                                setLoadedTheme({ ...theme, identifier: newIdentifier });
                                notify({ title: "saved theme", message: "saved theme successfully" });
                                
                                const activeTheme = getSetting("activeTheme");
                                if (activeTheme === newIdentifier) {
                                    const tokens = {};
                                    for (const [name, value] of Object.entries(theme.colors ?? {})) tokens[`--color-${name}`] = value;
                                    for (const [name, value] of Object.entries(theme.gradients ?? {})) tokens[`--background-image-${name}`] = value;
                                    const overrideColors = theme.overrides?.colors ?? {};
                                    const overrideGradients = theme.overrides?.gradients ?? {};
                                    for (const [name, value] of Object.entries(overrideColors)) tokens[`--color-${name}`] = value;
                                    for (const [name, value] of Object.entries(overrideGradients)) tokens[`--background-image-${name}`] = value;
                                    applyActiveTheme(tokens);
                                    
                                    const bg = theme.components?.background?.background;
                                    const stroke = theme.components?.background?.border;
                                    const windowRules = [];
                                    const tabRules = [];
                                    let ring = "";
                                    const asLayer = (v) => {
                                        const value = resolveToken(v);
                                        if (isGradient(value) || value?.startsWith("var(--background-image-")) return value;
                                        return `linear-gradient(${value}, ${value})`;
                                    };
                                    const strokeGradient = isGradient(stroke) || isTokenGradient(stroke);

                                    if (bg) {
                                        tabRules.push(`background-image: ${asLayer(bg)} !important;`);
                                    }

                                    if (strokeGradient) {
                                        const strokeVal = resolveToken(stroke);
                                        windowRules.push("border-color: transparent !important;");
                                        windowRules.push("overflow: visible !important;");
                                        ring = `[data-window][data-window]::after { content: ""; position: absolute; inset: calc(var(--window-border, 2px) * -1); z-index: 1; box-sizing: border-box; padding: var(--window-border, 2px); border-radius: inherit; pointer-events: none; background: ${strokeVal}; background-origin: border-box; background-clip: border-box; -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }`;
                                        if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
                                    } else {
                                        if (stroke) windowRules.push(`border-color: ${resolveToken(stroke)} !important;`);
                                        if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
                                    }

                                    document.querySelectorAll("style[data-active-theme-window]").forEach((s) => s.remove());
                                    if (windowRules.length || tabRules.length) {
                                        const style = document.createElement("style");
                                        style.dataset.activeThemeWindow = "";
                                        const windowCss = windowRules.length ? `[data-window][data-window] { ${windowRules.join(" ")} } ${ring}` : "";
                                        const tabCss = tabRules.length ? `[data-tab-shell] { ${tabRules.join(" ")} }` : "";
                                        style.textContent = `${windowCss} ${tabCss}`;
                                        document.head.appendChild(style);
                                    }
                                }
                            });
                    })
                    .catch((err) => {
                        notify({ title: "could not save theme", message: String(err), error: true });
                    });
                return;
            }
            
            const overrideColors = {};
            const overrideGradients = {};
            for (const [k, v] of Object.entries(tokenOverrides)) {
                if (k.startsWith("--color-")) {
                    const name = k.replace("--color-", "");
                    if (baseTokens[k] !== v) overrideColors[name] = v;
                } else if (k.startsWith("--background-image-")) {
                    const name = k.replace("--background-image-", "");
                    if (baseTokens[k] !== v) overrideGradients[name] = v;
                }
            }
            const components = withStyles(loadedTheme.components);
            if (windowPaint.bg || windowPaint.stroke) {
                components.background = {
                    ...(windowPaint.bg ? { background: windowPaint.bg } : {}),
                    ...(windowPaint.stroke ? { border: windowPaint.stroke } : {}),
                };
            }
            const theme = {
                name: themeName,
                author: themeAuthor,
                identifier: loadedTheme.identifier,
                ...(Object.keys(components).length ? { components } : {}),
                colors: loadedTheme.colors ?? {},
                gradients: loadedTheme.gradients ?? {},
            };
            if (Object.keys(overrideColors).length || Object.keys(overrideGradients).length) {
                theme.overrides = {
                    ...(Object.keys(overrideColors).length ? { colors: overrideColors } : {}),
                    ...(Object.keys(overrideGradients).length ? { gradients: overrideGradients } : {}),
                };
            }
            invoke("save_theme", { identifier, contents: JSON.stringify(theme, null, 4) })
                .then(() => {
                    setHasUnsavedChanges(false);
                    refreshThemes();
                    notify({ title: "saved theme", message: "saved theme successfully" });
                    
                    const activeTheme = getSetting("activeTheme");
                    if (activeTheme === identifier) {
                        const tokens = {};
                        for (const [name, value] of Object.entries(theme.colors ?? {})) tokens[`--color-${name}`] = value;
                        for (const [name, value] of Object.entries(theme.gradients ?? {})) tokens[`--background-image-${name}`] = value;
                        const overrideColors = theme.overrides?.colors ?? {};
                        const overrideGradients = theme.overrides?.gradients ?? {};
                        for (const [name, value] of Object.entries(overrideColors)) tokens[`--color-${name}`] = value;
                        for (const [name, value] of Object.entries(overrideGradients)) tokens[`--background-image-${name}`] = value;
                        applyActiveTheme(tokens);
                        
                        const bg = theme.components?.background?.background;
                        const stroke = theme.components?.background?.border;
                        const windowRules = [];
                        const tabRules = [];
                        let ring = "";
                        const asLayer = (v) => {
                            const value = resolveToken(v);
                            if (isGradient(value) || value?.startsWith("var(--background-image-")) return value;
                            return `linear-gradient(${value}, ${value})`;
                        };
                        const strokeGradient = isGradient(stroke) || isTokenGradient(stroke);

                        if (bg) {
                            tabRules.push(`background-image: ${asLayer(bg)} !important;`);
                        }

                        if (strokeGradient) {
                            const strokeVal = resolveToken(stroke);
                            windowRules.push("border-color: transparent !important;");
                            windowRules.push("overflow: visible !important;");
                            ring = `[data-window][data-window]::after { content: ""; position: absolute; inset: calc(var(--window-border, 2px) * -1); z-index: 1; box-sizing: border-box; padding: var(--window-border, 2px); border-radius: inherit; pointer-events: none; background: ${strokeVal}; background-origin: border-box; background-clip: border-box; -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }`;
                            if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
                        } else {
                            if (stroke) windowRules.push(`border-color: ${resolveToken(stroke)} !important;`);
                            if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
                        }

                        document.querySelectorAll("style[data-active-theme-window]").forEach((s) => s.remove());
                        if (windowRules.length || tabRules.length) {
                            const style = document.createElement("style");
                            style.dataset.activeThemeWindow = "";
                            const windowCss = windowRules.length ? `[data-window][data-window] { ${windowRules.join(" ")} } ${ring}` : "";
                            const tabCss = tabRules.length ? `[data-tab-shell] { ${tabRules.join(" ")} }` : "";
                            style.textContent = `${windowCss} ${tabCss}`;
                            document.head.appendChild(style);
                        }
                    }
                })
                .catch((err) => {
                    notify({ title: "could not save theme", message: String(err), error: true });
                });
        }
        onAction?.(id, selected);
    };

    const confirmNewTheme = () => {
        const name = newThemeName.trim();
        if (!name) return;
        if (isReservedAuthor(newThemeAuthor)) {
            rejectReservedAuthor();
            return;
        }
        invoke("create_theme", { name, author: newThemeAuthor.trim(), themeType: newThemeType })
            .then((identifier) => {
                refreshThemes();
                onAction?.("newTheme", identifier);
            })
            .catch((err) => console.error("create_theme failed:", err));
        setNewThemeModal(false);
    };

    const confirmDelete = () => {
        if (!deletingIdentifier) return;
        const identifier = deletingIdentifier;
        setConfirmDeleteModal(false);
        setDeletingIdentifier(null);
        invoke("delete_theme", { identifier })
            .then(() => {
                if (selected === `manager-${identifier}`) setSelected(null);
                refreshThemes();
                onAction?.("themeDeleted", identifier);
            })
            .catch((err) => console.error("delete theme failed:", err));
    };

    const goBack = () => {
        if (!hidden) {
            onClose?.();
            return;
        }
        if (hasUnsavedChanges) {
            setConfirmExitModal(true);
            return;
        }
        exitingEditorRef.current = true;
        setHidden(false);
        setClosing(false);
        setLoadedTheme(null);
        setThemeName("");
        setThemeAuthor("");
        setBaseTokens({});
        setTokenOverrides({});
        setWindowPaint({});
        reapplyActiveTheme().then(() => { exitingEditorRef.current = false; });
    };

    const confirmExit = (save) => {
        setConfirmExitModal(false);
        const cleanup = () => {
            exitingEditorRef.current = true;
            setHidden(false);
            setClosing(false);
            setLoadedTheme(null);
            setThemeName("");
            setThemeAuthor("");
            setBaseTokens({});
            setTokenOverrides({});
            setWindowPaint({});
            setHasUnsavedChanges(false);
            reapplyActiveTheme().then(() => { exitingEditorRef.current = false; });
        };
        if (save && loadedTheme && selected && isReservedAuthor(themeAuthor)) {
            rejectReservedAuthor();
            cleanup();
            return;
        }
        if (save && loadedTheme && selected) {
            const identifier = selected.replace("manager-", "");
            const overrideColors = {};
            const overrideGradients = {};
            for (const [k, v] of Object.entries(tokenOverrides)) {
                if (k.startsWith("--color-")) {
                    const name = k.replace("--color-", "");
                    if (baseTokens[k] !== v) overrideColors[name] = v;
                } else if (k.startsWith("--background-image-")) {
                    const name = k.replace("--background-image-", "");
                    if (baseTokens[k] !== v) overrideGradients[name] = v;
                }
            }
            const components = withStyles(loadedTheme.components);
            if (windowPaint.bg || windowPaint.stroke) {
                components.background = {
                    ...(windowPaint.bg ? { background: windowPaint.bg } : {}),
                    ...(windowPaint.stroke ? { border: windowPaint.stroke } : {}),
                };
            }
            const theme = {
                name: themeName,
                author: themeAuthor,
                identifier: loadedTheme.identifier,
                ...(Object.keys(components).length ? { components } : {}),
                colors: loadedTheme.colors ?? {},
                gradients: loadedTheme.gradients ?? {},
            };
            if (Object.keys(overrideColors).length || Object.keys(overrideGradients).length) {
                theme.overrides = {
                    ...(Object.keys(overrideColors).length ? { colors: overrideColors } : {}),
                    ...(Object.keys(overrideGradients).length ? { gradients: overrideGradients } : {}),
                };
            }
            invoke("save_theme", { identifier, contents: JSON.stringify(theme, null, 4) })
                .then(() => {
                    refreshThemes();
                    notify({ title: "saved theme", message: "saved theme successfully" });
                    
                    const activeTheme = getSetting("activeTheme");
                    if (activeTheme === identifier) {
                        const tokens = {};
                        for (const [name, value] of Object.entries(theme.colors ?? {})) tokens[`--color-${name}`] = value;
                        for (const [name, value] of Object.entries(theme.gradients ?? {})) tokens[`--background-image-${name}`] = value;
                        const overrideColors = theme.overrides?.colors ?? {};
                        const overrideGradients = theme.overrides?.gradients ?? {};
                        for (const [name, value] of Object.entries(overrideColors)) tokens[`--color-${name}`] = value;
                        for (const [name, value] of Object.entries(overrideGradients)) tokens[`--background-image-${name}`] = value;
                        applyActiveTheme(tokens);
                        
                        const bg = theme.components?.background?.background;
                        const stroke = theme.components?.background?.border;
                        const windowRules = [];
                        const tabRules = [];
                        let ring = "";
                        const asLayer = (v) => {
                            const value = resolveToken(v);
                            if (isGradient(value) || value?.startsWith("var(--background-image-")) return value;
                            return `linear-gradient(${value}, ${value})`;
                        };
                        const strokeGradient = isGradient(stroke) || isTokenGradient(stroke);

                        if (bg) {
                            tabRules.push(`background-image: ${asLayer(bg)} !important;`);
                        }

                        if (strokeGradient) {
                            const strokeVal = resolveToken(stroke);
                            windowRules.push("border-color: transparent !important;");
                            windowRules.push("overflow: visible !important;");
                            ring = `[data-window][data-window]::after { content: ""; position: absolute; inset: calc(var(--window-border, 2px) * -1); z-index: 1; box-sizing: border-box; padding: var(--window-border, 2px); border-radius: inherit; pointer-events: none; background: ${strokeVal}; background-origin: border-box; background-clip: border-box; -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }`;
                            if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
                        } else {
                            if (stroke) windowRules.push(`border-color: ${resolveToken(stroke)} !important;`);
                            if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
                        }

                        document.querySelectorAll("style[data-active-theme-window]").forEach((s) => s.remove());
                        if (windowRules.length || tabRules.length) {
                            const style = document.createElement("style");
                            style.dataset.activeThemeWindow = "";
                            const windowCss = windowRules.length ? `[data-window][data-window] { ${windowRules.join(" ")} } ${ring}` : "";
                            const tabCss = tabRules.length ? `[data-tab-shell] { ${tabRules.join(" ")} }` : "";
                            style.textContent = `${windowCss} ${tabCss}`;
                            document.head.appendChild(style);
                        }
                    }
                    
                    cleanup();
                })
                .catch((err) => {
                    notify({ title: "could not save theme", message: String(err), error: true });
                    cleanup();
                });
            return;
        }
        cleanup();
    };

    const tokenValue = (token) => tokenOverrides[token] ?? getComputedStyle(document.documentElement).getPropertyValue(token).trim();
    const setToken = (token, value) => {
        setTokenOverrides((current) => ({ ...current, [token]: value }));
        setHasUnsavedChanges(true);
    };

    useEffect(() => () => clearTimeout(hideTimer.current), []);

    useEffect(() => {
        if (!hidden) return;
        const cleanup = applyThemeTokens(tokenOverrides);
        return () => {
            if (!exitingEditorRef.current) cleanup();
        };
    }, [tokenOverrides, hidden]);

    useEffect(() => {
        const rules = [];
        let ring = "";
        const asLayer = (v) => {
            const value = resolveToken(v, tokenOverrides);
            if (isGradient(value) || value?.startsWith("var(--background-image-") || value?.startsWith("var(--gradient-")) return value;
            return `linear-gradient(${value}, ${value})`;
        };
        const strokeGradient = isGradient(windowPaint.stroke) || isTokenGradient(windowPaint.stroke, tokenOverrides);
        const windowEl = document.querySelector("[data-window]");

        if (strokeGradient) {
            const strokeVal = resolveToken(windowPaint.stroke, tokenOverrides);
            rules.push("border-color: transparent !important;");
            rules.push("overflow: visible !important;");
            ring = `[data-window][data-window]::after { content: ""; position: absolute; inset: calc(var(--window-border, 2px) * -1); z-index: 1; box-sizing: border-box; padding: var(--window-border, 2px); border-radius: inherit; pointer-events: none; background: ${strokeVal}; background-origin: border-box; background-clip: border-box; -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }`;
            if (windowPaint.bg) rules.push(`background-image: ${asLayer(windowPaint.bg)} !important;`);
        } else {
            if (windowPaint.stroke) rules.push(`border-color: ${resolveToken(windowPaint.stroke, tokenOverrides)} !important;`);
            if (windowPaint.bg) rules.push(`background-image: ${asLayer(windowPaint.bg)} !important;`);
        }

        windowEl?.style.removeProperty("--background-image-toolbar");
        windowEl?.style.removeProperty("background-size");
        windowEl?.style.removeProperty("background-position");

        if (!rules.length && !ring) return;
        const style = document.createElement("style");
        style.textContent = `[data-window][data-window] { ${rules.join(" ")} } ${ring}`;
        document.head.appendChild(style);
        return () => style.remove();
    }, [windowPaint, tokenOverrides]);

    useEffect(() => {
        if (!mounted) {
            clearComponentOverrides();
            exitingEditorRef.current = true;
            setBaseTokens({});
            setTokenOverrides({});
            setWindowPaint({});
            reapplyActiveTheme();
        }
    }, [mounted]);

    useEffect(() => {
        if (open) {
            clearTimeout(hideTimer.current);
            lastClick.current = { id: null, at: 0 };
            setMounted(true);
            setHidden(false);
            setClosing(false);
            refreshThemes();
            return;
        }
        const timeout = setTimeout(() => setMounted(false), 275);
        return () => clearTimeout(timeout);
    }, [open]);

    if (!open && !mounted) return null;

    return (
        <section
            data-solid
            data-window
            className={`[--window-border:3px] ${disableManagerDots ? "" : "dot-grid"} fixed inset-0 m-auto flex select-none flex-col overflow-hidden rounded-2xl border-3 border-stroke shadow-[0_2px_8px_1px_rgba(0,0,0,0.27)] ${
                open ? "panel-in" : "panel-out pointer-events-none"
            }`}
            style={{ width, height, maxWidth: "calc(100dvw - 2rem)", maxHeight: "calc(100dvh - 2rem)" }}
        >
            <header className="flex h-fit shrink-0 items-center gap-1.5 p-2">
                <button
                    type="button"
                    onClick={goBack}
                    className="cursor-pointer rounded-md border-2 border-transparent p-0.5 text-text-white/60 transition-colors hover:border-hover"
                >
                    <IconArrowBack strokeWidth={2} className="size-5.5" />
                </button>
                <Divider className="h-6" />
            </header>
            <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] px-4 pb-4 scrollbar-none h-full [&::-webkit-scrollbar]:hidden">
                {!hidden && (
                    <div
                        className={`col-start-1 row-start-1 min-h-0 origin-center transition-[opacity,scale,filter] ease-slow ${
                            closing ? "pointer-events-none scale-95 opacity-0 blur-xs" : "scale-100 opacity-100 blur-none"
                        }`}
                        style={{ transitionDuration: `${hideDuration}ms` }}
                    >
                        <Stack
                            direction="horizontal"
                            fill
                            sections={makeManagerSections(themes)}
                            onAction={handleAction}
                            {...stubs}
                            ctx={{ ...stubs.ctx, selectedProject: selected, selectProject, preview: selected ? <ThemePreview key={selected} tokens={previewTokens} bg={previewPaint.bg} stroke={previewPaint.stroke} author={previewAuthor} name={previewName} /> : null, lockedTheme: themes.find((t) => `manager-${t.identifier}` === selected)?.locked ?? false }}
                        />
                    </div>
                )}
                {(closing || hidden) && (
                    <div className="tab-layout-in col-start-1 row-start-1 min-h-0">
                        <Stack
                            direction="horizontal"
                            fill
                            sections={componentsTab === "colors" ? [colorsSection, colorsGallery] : [makeComponentsSection(componentQuery), componentPreviewSection, componentPropertiesSection]}
                            onAction={handleAction}
                            {...stubs}
                            ctx={{
                                ...stubs.ctx,
                                swapKey: componentsTab,
                                selectedComponent,
                                selectComponent: (component) => {
                                    setSelectedComponent(component.id === selectedComponent ? null : component.id);
                                    setSelectedElement(null);
                                },
                                selectedElement,
                                selectElement: setSelectedElement,
                                tokenValue,
                                setToken,
                                themeName,
                                setThemeName: (name) => {
                                    setThemeName(name);
                                    setHasUnsavedChanges(true);
                                },
                                themeAuthor,
                                setThemeAuthor: (author) => {
                                    if (isReservedAuthor(author)) rejectReservedAuthor();
                                    setThemeAuthor(author);
                                    setHasUnsavedChanges(true);
                                },
                                windowPaint,
                                setWindowPaint: (kind, value) => { setWindowPaint((current) => ({ ...current, [kind]: value })); setHasUnsavedChanges(true); },
                                switchers: {
                                    "manager-components": { value: componentsTab, onChange: setComponentsTab },
                                    "manager-component-preview": { value: previewTab, onChange: setPreviewTab },
                                },
                                searches: { "manager-components": { value: componentQuery, onChange: setComponentQuery } },
                                lockedTheme: themes.find((t) => `manager-${t.identifier}` === selected)?.locked ?? false,
                            }}
                        />
                    </div>
                )}
            </div>
            <Modal
                open={newThemeModal}
                title="new theme"
                onClose={() => setNewThemeModal(false)}
                actions={[
                    { label: "cancel", variant: "secondary", onClick: () => setNewThemeModal(false) },
                    {
                        label: "create",
                        disabled: !newThemeName.trim(),
                        onClick: confirmNewTheme,
                    },
                ]}
            >
                <div className="flex flex-col gap-2">
                    <TextField
                        autoFocus
                        label="name"
                        placeholder="theme name"
                        value={newThemeName}
                        onChange={setNewThemeName}
                        onValueChange={setNewThemeName}
                        onEnter={confirmNewTheme}
                    />
                    <TextField
                        label="author"
                        placeholder="discord @handle"
                        value={newThemeAuthor}
                        onChange={setNewThemeAuthor}
                        onValueChange={setNewThemeAuthor}
                        onEnter={confirmNewTheme}
                    />
                    <Dropdown
                        label="type"
                        value={newThemeType}
                        onChange={setNewThemeType}
                        options={[
                            { value: "dark", label: "dark" },
                            { value: "light", label: "light" },
                            { value: "misc", label: "misc" },
                        ]}
                    />
                </div>
            </Modal>
            <Modal
                open={confirmExitModal}
                title="unsaved changes"
                onClose={() => setConfirmExitModal(false)}
                actions={[
                    { label: "don't save", variant: "secondary", onClick: () => confirmExit(false) },
                    { label: "save", onClick: () => confirmExit(true) },
                ]}
            >
                <div className="text-sm text-text-white/80">
                    you have unsaved changes. save before exiting?
                </div>
            </Modal>
            <Modal
                open={confirmDeleteModal}
                title="delete theme"
                onClose={() => setConfirmDeleteModal(false)}
                actions={[
                    { label: "cancel", variant: "secondary", onClick: () => setConfirmDeleteModal(false) },
                    { label: "delete", onClick: confirmDelete },
                ]}
            >
                <div className="text-sm text-text-white/80">
                    are you sure you would like to delete this theme?
                </div>
            </Modal>
            <input
                ref={themePicker}
                type="file"
                accept=".json,.jsonc"
                hidden
                onChange={handleThemeFile}
            />
        </section>
    );
}
