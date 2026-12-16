// @limnixz

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openPath } from "@tauri-apps/plugin-opener";
import { enableClickThrough } from "./utils/clickThrough";
import { Sidebar, Switcher, Tab, Search, Explorer, Notifications, Modal, ManagerWindow } from "./Components";
import { externalTabs, executorTabs } from "./utils/tabs";
import { allTabs, initialTabState, isOpenInGroup, tabReducer, visibleOpenIds } from "./utils/tabState";
import { searchIndex } from "./utils/searchIndex";
import { bindings, importConfig, readAll, resetAll, resetFeatureDefaults, savePosition, send, subscribe, teleportToSavedPosition } from "./utils/backend";
import { getSetting, loadLayout, setPanelState, setSetting } from "./utils/layoutStore";
import { applyActiveTheme, resolveToken, isTokenGradient, isGradient } from "./utils/themeTokens";
import { loadComponentStyles } from "./utils/componentStyles";
import { features, topLevelToggleKeys } from "./utils/features";
import { notify } from "./utils/notifications";
import { setShift } from "./utils/shiftState";
import "./App.css";

const same = (a, b) =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => item === b[index]));

const nextConfigName = (names) => {
  const taken = new Set(names.map((name) => name.toLowerCase()));
  if (!taken.has("new config")) return "New Config";
  let number = 2;
  while (taken.has(`new config (${number})`)) number += 1;
  return `New Config (${number})`;
};

const flattenFeatureItems = (sections) =>
  sections.flatMap((section) => [section, ...flattenFeatureItems(section.sections ?? section.children ?? [])]);

const sharedWhitelistKeys = (data) => {
  const whitelist = data?.whitelist;
  if (!whitelist || typeof whitelist !== "object" || !Array.isArray(whitelist.players)) return [];
  const keys = [];
  for (const [featureId, feature] of Object.entries(features)) {
    for (const item of flattenFeatureItems(feature.columns?.flat?.() ?? [])) {
      if (!item.sharedList || !item.sharedToggle || item.kind !== "list") continue;
      const toggle = item.sharedToggle;
      const toggleItem = flattenFeatureItems(feature.columns?.flat?.() ?? []).find((entry) => entry.id === toggle);
      const [group, field] = [].concat(toggleItem?.api ?? []);
      if (group && field && whitelist[field] && whitelist.players) keys.push(`${featureId}.${item.id}`);
    }
  }
  return keys;
};

const currentConfigContents = async () => {
  try {
    return JSON.stringify(await readAll(), null, 4);
  } catch {
    return invoke("read_external_config");
  }
};

const keyboardKeyNames = {
  Space: "space",
  Tab: "tab",
  Enter: "enter",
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

const keyboardKeyName = (code) => {
  if (keyboardKeyNames[code]) return keyboardKeyNames[code];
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

const matchesKeybind = (binding, event) => {
  if (typeof binding !== "string" || !binding.trim()) return false;
  const key = keyboardKeyName(event.code);
  if (!key) return false;
  const parts = binding.toLowerCase().split("+").map((part) => part.trim().replace(/^right /, ""));
  const modifierNames = new Set(["shift", "control", "option", "command"]);
  const expectedKey = parts.find((part) => !modifierNames.has(part));
  const expectedModifiers = parts.filter((part) => modifierNames.has(part)).sort();
  const actualModifiers = [
    event.shiftKey && "shift",
    event.ctrlKey && "control",
    event.altKey && "option",
    event.metaKey && "command",
  ].filter(Boolean).sort();
  return expectedKey === key &&
    expectedModifiers.length === actualModifiers.length &&
    expectedModifiers.every((modifier, index) => modifier === actualModifiers[index]);
};

const savedSettings = {
  "nav-settings.panelCollision": ["panelCollision", false],
  "nav-settings.createTabOnClick": ["createTabOnClick", true],
  "nav-settings.tabCreation": ["tabCreation", "right"],
  "nav-settings.active config": ["activeConfig", "none"],
};

function App() {
  const [state, dispatch] = useReducer(tabReducer, initialTabState);
  const [values, setValues] = useState({});
  const [binds, setBinds] = useState({});
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [detached, setDetached] = useState([]);
  const [savePrompt, setSavePrompt] = useState(null);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [configAction, setConfigAction] = useState(null);
  const [managerOpen, setManagerOpen] = useState(false);
  const managerOpenRef = useRef(false);
  managerOpenRef.current = managerOpen;

  const loadTheme = useCallback((identifier) => {
    invoke("load_theme", { identifier })
      .then((raw) => {
        try {
          const theme = JSON.parse(raw.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, ""));
          const overrides = {};
          for (const [k, v] of Object.entries(theme.colors ?? {})) overrides[`--color-${k}`] = v;
          for (const [k, v] of Object.entries(theme.gradients ?? {})) overrides[`--background-image-${k}`] = v;
          for (const [k, v] of Object.entries(theme.overrides?.colors ?? {})) overrides[`--color-${k}`] = v;
          for (const [k, v] of Object.entries(theme.overrides?.gradients ?? {})) overrides[`--background-image-${k}`] = v;
          applyActiveTheme(overrides);
          loadComponentStyles(theme.components?.styles);
          const bg = theme.components?.background?.background;
          const stroke = theme.components?.background?.border;
          document.querySelectorAll("style[data-active-theme-window]").forEach((s) => s.remove());
          const windowRules = [];
          const tabRules = [];
          let ring = "";
          const asLayer = (v) => {
            const value = resolveToken(v, overrides);
            if (isGradient(value) || value?.startsWith("var(--background-image-") || value?.startsWith("var(--gradient-")) return value;
            return `linear-gradient(${value}, ${value})`;
          };
          const strokeGradient = isGradient(stroke) || isTokenGradient(stroke, overrides);

          if (bg) {
            tabRules.push(`background-image: ${asLayer(bg)} !important;`);
          }

          if (strokeGradient) {
            const strokeVal = resolveToken(stroke, overrides);
            windowRules.push("border-color: transparent !important;");
            windowRules.push("overflow: visible !important;");
            ring = `[data-window][data-window]::after { content: ""; position: absolute; inset: calc(var(--window-border, 2px) * -1); z-index: 1; box-sizing: border-box; padding: var(--window-border, 2px); border-radius: inherit; pointer-events: none; background: ${strokeVal}; background-origin: border-box; background-clip: border-box; -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }`;
            if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
          } else {
            if (stroke) windowRules.push(`border-color: ${resolveToken(stroke, overrides)} !important;`);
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
          console.error("theme parse failed", err);
          if (identifier !== "noxium-dark") loadTheme("noxium-dark");
        }
      })
      .catch((err) => {
        console.error("theme load failed", err);
        if (identifier !== "noxium-dark") {
          setSetting("activeTheme", "noxium-dark");
          loadTheme("noxium-dark");
        }
      });
  }, []);

  const detachCounter = useRef(0);
  const [focusRequest, setFocusRequest] = useState(null);
  const configPicker = useRef(null);
  const configPickerMode = useRef("use");
  const configPickerHost = useRef(null);
  useEffect(() => {
    if (!focusRequest) return;
    const timer = setTimeout(() => setFocusRequest(null), 2500);
    return () => clearTimeout(timer);
  }, [focusRequest]);
  useEffect(() => {
    if (!managerOpen) return;
    const onKeyDown = (event) => {
      if (event.key === "Escape") setManagerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [managerOpen]);
  const touched = useRef({});
  const switchConfig = useCallback(async (name) => {
    if (name === "none") return;
    try {
      await importConfig(await invoke("read_saved_config", { name }));
    } catch (error) {
      setSetting("activeConfig", "none");
      setValues((current) => ({ ...current, "nav-settings.active config": "none" }));
      notify({
        title: "config switch failed",
        message: error instanceof Error ? error.message : String(error),
        error,
      });
    }
  }, []);
  const setValue = useCallback((key, value) => {
    if (key === "nav-settings.active config") void switchConfig(value);
    const saved = savedSettings[key];
    if (saved) setSetting(saved[0], typeof saved[1] === "boolean" ? Boolean(value) : value);
    const binding = bindings[key];
    if (binding) {
      touched.current[key] = Date.now();
      send(binding.feature, binding.field, binding.invert ? !value : value);
    }
    setValues((current) => ({ ...current, [key]: value }));
  }, [switchConfig]);

  useEffect(() => {
    loadLayout().then(() => {
      const stored = Object.fromEntries(Object.entries(savedSettings).map(([key, [name, fallback]]) => [key, getSetting(name, fallback)]));
      setValues((current) => ({ ...current, ...stored }));

      const activeTheme = getSetting("activeTheme", "noxium-dark");
      loadTheme(activeTheme);
    });
  }, [loadTheme]);

  const applySnapshot = useCallback((data, force = false) => {
    const now = Date.now();
    setBinds((current) => {
      let next = current;
      for (const [group, section] of Object.entries(data ?? {})) {
        if (!section || typeof section !== "object" || !("toggle" in section)) continue;
        if (!force && now - (touched.current[`bind.${group}`] ?? 0) < 1000) continue;
        if (same(section.toggle, current[group])) continue;
        if (next === current) next = { ...current };
        next[group] = section.toggle;
      }
      return next;
    });
    setValues((current) => {
      let next = current;
      const sharedKeys = new Set(sharedWhitelistKeys(data));
      for (const [key, { feature, field, invert }] of Object.entries(bindings)) {
        if (sharedKeys.has(key)) continue;
        const stored = data[feature]?.[field];
        const value = invert && typeof stored === "boolean" ? !stored : stored;
        if (value === undefined || same(value, current[key])) continue;
        if (!force && now - (touched.current[key] ?? 0) < 1000) continue;
        if (next === current) next = { ...current };
        next[key] = value;
      }
      const players = data?.whitelist?.players;
      if (Array.isArray(players)) {
        for (const key of sharedKeys) {
          if (same(players, current[key])) continue;
          if (!force && now - (touched.current[key] ?? 0) < 1000) continue;
          if (next === current) next = { ...current };
          next[key] = players;
        }
      }
      return next;
    });
  }, []);

  const refreshFromApi = useCallback(async (force = false) => {
    try {
      applySnapshot(await readAll(), force);
    } catch (error) {
      console.error("config sync failed", error);
    }
  }, [applySnapshot]);

  const changeBind = useCallback((group, value) => {
    touched.current[`bind.${group}`] = Date.now();
    setBinds((current) => ({ ...current, [group]: value }));
    void send(group, "toggle", value)
      .then(() => refreshFromApi(true))
      .catch((error) => console.error("keybind update failed", error));
  }, [refreshFromApi]);

  const restoreFeatureDefaults = useCallback(async (targets) => {
    try {
      applySnapshot(await resetFeatureDefaults(targets), true);
      touched.current = {};
      return true;
    } catch (error) {
      notify({
        title: "settings reset failed",
        message: error instanceof Error ? error.message : String(error),
        error,
      });
      return false;
    }
  }, [applySnapshot]);

  useEffect(() => subscribe(applySnapshot), [applySnapshot]);

  useEffect(() => {
    const timers = new Set();
    const onKeyDown = (event) => {
      if (event.repeat || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable='true'], [data-bind-pill]")) return;
      if (!Object.values(binds).some((binding) => matchesKeybind(binding, event))) return;
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        refreshFromApi(true);
      }, 75);
      timers.add(timer);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      timers.forEach(clearTimeout);
    };
  }, [binds, refreshFromApi]);

  const handleConfigFile = async (event) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!/\.(json|jsonc)$/i.test(file.name)) {
      notify({
        title: "config import failed",
        message: "Choose a .json or .jsonc file.",
        error: "Choose a .json or .jsonc file.",
      });
      return;
    }

    try {
      const contents = await file.text();
      if (configPickerMode.current === "save") {
        await invoke("check_config", { contents });
        const stem = file.name.replace(/\.(json|jsonc)$/i, "").trim();
        const fallback = stem || nextConfigName(await invoke("saved_config_names"));
        setSavePrompt({ name: fallback, fallback, contents, host: configPickerHost.current });
        return;
      }
      await importConfig(contents);
    } catch (error) {
      notify({
        title: "config import failed",
        message: error instanceof Error ? error.message : String(error),
        error,
      });
    }
  };

  const confirmRestoreDefaults = async () => {
    setResetConfirm(false);
    const active = topLevelToggleKeys().filter((key) => bindings[key] && values[key] === true);
    active.forEach((key) => setValue(key, false));
    touched.current = {};
    try {
      await resetAll();
      applySnapshot(await readAll(), true);
    } catch (error) {
      notify({
        title: "settings reset failed",
        message: error instanceof Error ? error.message : String(error),
        error,
      });
    }
  };

  const confirmSaveConfig = async () => {
    if (!savePrompt) return;
    const name = savePrompt.name.trim() || savePrompt.fallback;
    const imported = savePrompt.contents;
    setSavePrompt(null);
    try {
      const contents = imported ?? await currentConfigContents();
      await invoke("save_config", { name, contents });
      window.dispatchEvent(new Event("noxium-saved-configs"));
    } catch (error) {
      notify({
        title: "config save failed",
        message: error instanceof Error ? error.message : String(error),
        error,
      });
    }
  };

  const confirmConfigAction = async () => {
    if (!configAction) return;
    const { kind, name } = configAction;
    setConfigAction(null);
    try {
      if (kind === "delete") {
        await invoke("delete_saved_config", { name });
        setValue("nav-settings.active config", "none");
        window.dispatchEvent(new Event("noxium-saved-configs"));
        notify({ title: "config deleted", message: name });
        return;
      }
      await invoke("overwrite_saved_config", { name, contents: await currentConfigContents() });
      notify({ title: "config overwritten", message: name });
    } catch (error) {
      notify({
        title: kind === "delete" ? "config delete failed" : "config overwrite failed",
        message: error instanceof Error ? error.message : String(error),
        error,
      });
    }
  };

  const handleAction = useCallback(async (id, host) => {
    if (id === "savePosition") {
      try {
        await savePosition();
        notify({ title: "position saved" });
      } catch (error) {
        notify({ title: "could not save position", message: error instanceof Error ? error.message : String(error), error });
      }
      return;
    }
    if (id === "returnToPosition") {
      try {
        await teleportToSavedPosition();
      } catch (error) {
        notify({ title: "could not return", message: error instanceof Error ? error.message : String(error), error });
      }
      return;
    }
    if (id === "testNotification") {
      notify({ title: "test notification", message: "this is what a notification looks like" });
      return;
    }
    if (id === "testErrorNotification") {
      notify({
        title: "test error notification",
        message: "this is what an error notification looks like",
        error: new Error("this is a test error"),
      });
      return;
    }
    if (id === "showConfig") {
      try {
        await openPath(await invoke("external_config_directory"));
      } catch (error) {
        notify({
          title: "could not open config folder",
          message: error instanceof Error ? error.message : String(error),
          error,
        });
      }
      return;
    }
    if (id === "saveConfig") {
      try {
        const fallback = nextConfigName(await invoke("saved_config_names"));
        setSavePrompt({ name: fallback, fallback, host });
      } catch (error) {
        notify({
          title: "config save failed",
          message: error instanceof Error ? error.message : String(error),
          error,
        });
      }
      return;
    }
    if (id === "overwriteConfig" || id === "deleteConfig") {
      const name = values["nav-settings.active config"];
      if (!name || name === "none") {
        notify({
          title: "no active config",
          message: "select a config in active config first",
          error: true,
        });
        return;
      }
      setConfigAction({ kind: id === "deleteConfig" ? "delete" : "overwrite", name, host });
      return;
    }
    if (id === "openNoxFolder") {
      try {
        await openPath(await invoke("noxium_directory"));
      } catch (error) {
        notify({
          title: "could not open noxium folder",
          message: error instanceof Error ? error.message : String(error),
          error,
        });
      }
      return;
    }
    if (id === "openManager") {
      setManagerOpen(true);
      return;
    }
    if (id === "importConfig" || id === "importSaveConfig") {
      configPickerMode.current = id === "importSaveConfig" ? "save" : "use";
      configPickerHost.current = host;
      configPicker.current?.click();
      return;
    }
    if (id === "disableAll") {
      const active = topLevelToggleKeys().filter((key) => bindings[key] && values[key] === true);
      active.forEach((key) => setValue(key, false));
      return;
    }
    if (id !== "resetSettings") return;
    setResetConfirm(true);
  }, [applySnapshot, setValue, values]);

  const handleManagerAction = useCallback((id, data) => {
    if (id === "themeDeleted") {
      const activeTheme = getSetting("activeTheme");
      if (activeTheme === data) {
        setSetting("activeTheme", "noxium-dark");
        loadTheme("noxium-dark");
      }
    }
  }, [loadTheme]);

  const registry = useRef(new Map());
  const panelCloseRequest = useRef(null);
  const registerPanelCloseRequest = useCallback((handler) => {
    panelCloseRequest.current = handler;
  }, []);

  const activeTab = allTabs.find((tab) => tab.id === state.activeId) ?? null;
  const activeCategory = activeTab ? activeTab.category : state.mode;
  const searchOpen = state.activeId === "nav-search";
  const searchItems = useMemo(
    () => searchIndex.filter((entry) => entry.category === state.mode || entry.category === "global"),
    [state.mode],
  );

  const detachedOpenIds = useMemo(
    () => detached.filter((panel) => panel.open && panel.mode === state.mode).flatMap((panel) => panel.tabIds),
    [detached, state.mode],
  );
  const detachTab = (tabId, point, grab) => {
    const id = `detached-${++detachCounter.current}`;
    setPanelState(id, { x: point.x, y: point.y });
    setDetached((list) => [...list, { id, mode: state.mode, tabIds: [tabId], activeId: tabId, open: true, adopt: grab }]);
  };
  const removeDetachedTab = (panelId, tabId) => {
    setDetached((list) => list.map((panel) => {
      if (panel.id !== panelId) return panel;
      const tabIds = panel.tabIds.filter((id) => id !== tabId);
      return {
        ...panel,
        tabIds,
        activeId: panel.activeId === tabId ? tabIds[tabIds.length - 1] ?? null : panel.activeId,
        open: tabIds.length > 0,
      };
    }));
  };
  const removeDetachedTabById = (tabId) => {
    const owner = detached.find((panel) => panel.open && panel.tabIds.includes(tabId));
    if (owner) removeDetachedTab(owner.id, tabId);
  };
  const moveTab = (tabId, targetId) => {
    if (targetId === "tab") {
      dispatch({ type: "toggleMulti", id: tabId });
      return;
    }
    setDetached((list) => list.map((panel) =>
      panel.id === targetId && !panel.tabIds.includes(tabId)
        ? { ...panel, tabIds: [...panel.tabIds, tabId], activeId: tabId }
        : panel,
    ));
  };
  useEffect(() => {
    if (!detached.some((panel) => panel.adopt)) return;
    const timer = setTimeout(() => setDetached((list) => list.map((panel) => panel.adopt ? { ...panel, adopt: null } : panel)), 150);
    return () => clearTimeout(timer);
  }, [detached]);
  useEffect(() => {
    if (!detached.some((panel) => !panel.open)) return;
    const timer = setTimeout(() => setDetached((list) => list.filter((panel) => panel.open)), 400);
    return () => clearTimeout(timer);
  }, [detached]);

  const selectTab = (id) => {
    if (id === "nav-explorer") {
      setExplorerOpen((open) => !open);
      dispatch({ type: "closeSearch" });
      return;
    }
    if (detachedOpenIds.includes(id)) {
      removeDetachedTabById(id);
      return;
    }
    dispatch({ type: id === "nav-search" ? "toggleSearch" : "select", id });
  };
  const goToSearchEntry = (entry) => {
    if (entry.featureId) {
      setFocusRequest({ tabId: entry.tabId, featureId: entry.featureId, parentId: entry.parentId, nonce: Date.now() });
    }
    if (detachedOpenIds.includes(entry.tabId)) {
      dispatch({ type: "closeSearch" });
      return;
    }
    selectTab(entry.tabId);
  };
  const activatePanelTab = (id) => dispatch({ type: "activate", id });
  const closePanelTab = (id) => dispatch({ type: "close", id });
  const closeAllTabs = () => dispatch({ type: "closeAll" });
  const changeMode = (mode) => dispatch({ type: "changeMode", mode });
  const toggleMultiTab = (id) => {
    if (detachedOpenIds.includes(id)) {
      removeDetachedTabById(id);
      return;
    }
    if (panelCloseRequest.current && isOpenInGroup(state, id)) {
      panelCloseRequest.current(id);
      return;
    }
    dispatch({ type: "toggleMulti", id });
  };

  const createTabOnClick = values["nav-settings.createTabOnClick"] ?? true;
  const tabCreationClick = values["nav-settings.tabCreation"] === "left" ? "left" : "right";
  const handleSidebarClick = (id) => {
    const standalone = allTabs.find((tab) => tab.id === id)?.standalone;
    if (createTabOnClick && tabCreationClick === "left" && !standalone) toggleMultiTab(id);
    else selectTab(id);
  };
  const handleSidebarContext = createTabOnClick ? (tabCreationClick === "right" ? toggleMultiTab : selectTab) : undefined;

  const openedTabIds = visibleOpenIds(state);
  const activeTabIsVisible = activeTab && (activeTab.category === state.mode || activeTab.category === "global");
  const displayedTabIds = openedTabIds.includes(activeTab?.id)
    ? openedTabIds
    : activeTabIsVisible ? [...openedTabIds, activeTab.id] : openedTabIds;
  const displayedTabs = displayedTabIds
    .map((id) => allTabs.find((tab) => tab.id === id))
    .filter((tab) => tab && tab.id !== "nav-search");

  useEffect(() => {
    const stopRects = enableClickThrough();
    let cursor = "default";
    let hovered = null;
    let lastTarget = null;
    let stopHover = null;
    let stopOutside = null;
    let stopCommand = null;
    let stopped = false;
    let commandHeld = false;
    let commandTimer;
    let lastPoint = null;
    const ghosted = new Set();
    const outermostSolid = (element) => {
      let root = element instanceof Element ? element.closest("[data-solid]") : null;
      while (root?.parentElement) {
        const parent = root.parentElement.closest("[data-solid]");
        if (!parent) break;
        root = parent;
      }
      return root;
    };
    const fades = new WeakMap();
    const fadeTo = (element, from, to, done) => {
      fades.get(element)?.cancel();
      const animation = element.animate([{ opacity: from }, { opacity: to }], { duration: 150, easing: "ease", fill: "forwards" });
      fades.set(element, animation);
      animation.onfinish = () => {
        if (done) {
          animation.cancel();
          fades.delete(element);
        }
      };
    };
    const ghost = (element) => {
      ghosted.add(element);
      element.setAttribute("data-ghost", "");
      fadeTo(element, Number(getComputedStyle(element).opacity) || 1, 0.25, false);
    };
    const unghost = (element) => {
      ghosted.delete(element);
      element.removeAttribute("data-ghost");
      fadeTo(element, Number(getComputedStyle(element).opacity) || 0.25, 1, true);
    };
    const within = (element, x, y) => {
      const rect = element.getBoundingClientRect();
      return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    };
    const ghostAt = (x, y) => {
      for (const element of [...ghosted]) {
        if (x >= 0 && within(element, x, y)) continue;
        unghost(element);
      }
      if (!commandHeld || x < 0) return;
      if ([...ghosted].some((element) => within(element, x, y))) return;
      const root = outermostSolid(document.elementFromPoint(x, y));
      if (!root || ghosted.has(root)) return;
      ghost(root);
    };
    const clearGhosts = () => {
      [...ghosted].forEach(unghost);
    };
    const setCursor = (next) => {
      if (next === cursor) return;
      cursor = next;
      invoke("set_pointer", { cursor: next }).catch((error) => console.error("cursor update failed", error));
    };
    const syncCursorAt = (target) => {
      lastTarget = target;
      const forced = document.documentElement.dataset.cursor;
      if (forced) {
        setCursor(forced);
        return;
      }
      const solid = target instanceof Element ? target.closest("[data-solid]") : null;
      if (!solid) {
        setCursor("default");
        return;
      }
      const style = getComputedStyle(target).cursor;
      setCursor(style === "ew-resize" || style === "col-resize" ? "ew-resize" : style.includes("resize") ? "resize" : style);
    };
    const setHovered = (next, x, y) => {
      if (next === hovered) return;
      const old = [];
      const current = [];
      for (let node = hovered; node; node = node.parentElement) old.push(node);
      for (let node = next; node; node = node.parentElement) current.push(node);
      old.filter((node) => !current.includes(node)).forEach((node) => node.removeAttribute("data-hover"));
      current.filter((node) => !old.includes(node)).forEach((node) => node.setAttribute("data-hover", ""));
      hovered?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: next, clientX: x, clientY: y }));
      next?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: hovered, clientX: x, clientY: y }));
      hovered = next;
    };
    listen("noxium-hover", ({ payload: [x, y] }) => {
      const found = x < 0 ? null : document.elementFromPoint(x, y);
      lastPoint = x < 0 ? null : [x, y];
      ghostAt(x, y);
      const solid = found?.closest("[data-solid]") ? found : null;
      setHovered(solid, x, y);
      syncCursorAt(solid);
    }).then((stop) => {
      if (stopped) stop();
      else stopHover = stop;
    });
    listen("noxium-command", ({ payload }) => {
      clearTimeout(commandTimer);
      if (!payload) {
        commandHeld = false;
        clearGhosts();
        return;
      }
      commandTimer = setTimeout(() => {
        commandHeld = true;
        if (lastPoint) ghostAt(lastPoint[0], lastPoint[1]);
      }, 350);
    }).then((stop) => {
      if (stopped) stop();
      else stopCommand = stop;
    });
    listen("noxium-outside-ui", () => setHovered(null, -1, -1)).then((stop) => {
      if (stopped) stop();
      else stopOutside = stop;
    });
    const syncCursor = (event) => {
      const target = event.target instanceof Element ? event.target : null;
      syncCursorAt(target);
    };
    const syncForcedCursor = () => {
      syncCursorAt(hovered ?? lastTarget);
    };
    const resetCursor = () => {
      setCursor("default");
    };
    const textField = (element) =>
      element instanceof HTMLTextAreaElement ||
      (element instanceof HTMLInputElement && !["button", "checkbox", "file", "image", "radio", "range", "reset", "submit"].includes(element.type));
    let timer;
    const syncTextInput = () => {
      clearTimeout(timer);
      timer = setTimeout(() => invoke("set_text_input", { active: textField(document.activeElement) }), 0);
    };
    const captureMouse = () => invoke("set_mouse_capture", { active: true });
    const releaseMouse = () => {
      invoke("set_mouse_capture", { active: false });
      if (!textField(document.activeElement)) {
        clearTimeout(timer);
        invoke("set_text_input", { active: false });
      }
    };
    const loseFocus = () => {
      releaseMouse();
    };
    document.addEventListener("focusin", syncTextInput);
    document.addEventListener("focusout", syncTextInput);
    document.addEventListener("pointermove", syncCursor, true);
    document.addEventListener("pointerover", syncCursor, true);
    document.addEventListener("noxium-cursor", syncForcedCursor);
    document.addEventListener("pointerdown", captureMouse, true);
    document.addEventListener("pointerup", releaseMouse, true);
    document.addEventListener("pointercancel", releaseMouse, true);
    window.addEventListener("blur", loseFocus);
    return () => {
      stopped = true;
      stopHover?.();
      stopOutside?.();
      stopCommand?.();
      clearTimeout(commandTimer);
      clearGhosts();
      setHovered(null, -1, -1);
      stopRects();
      clearTimeout(timer);
      document.removeEventListener("focusin", syncTextInput);
      document.removeEventListener("focusout", syncTextInput);
      document.removeEventListener("pointermove", syncCursor, true);
      document.removeEventListener("pointerover", syncCursor, true);
      document.removeEventListener("noxium-cursor", syncForcedCursor);
      delete document.documentElement.dataset.cursor;
      document.removeEventListener("pointerdown", captureMouse, true);
      document.removeEventListener("pointerup", releaseMouse, true);
      document.removeEventListener("pointercancel", releaseMouse, true);
      window.removeEventListener("blur", loseFocus);
      invoke("set_text_input", { active: false });
      resetCursor();
      releaseMouse();
    };
  }, []);

  useEffect(() => {
    let stopped = false;
    let unlistenAlt;
    let unlistenOutside;
    let unlistenClick;
    let unlistenShift;
    let previousPress = 0;
    listen("noxium-left-alt", () => {
      const now = performance.now();
      if (now - previousPress <= 400) {
        previousPress = 0;
        if (managerOpenRef.current) setManagerOpen(false);
        else dispatch({ type: "toggleSearch" });
      } else {
        previousPress = now;
      }
    }).then((stop) => {
      if (stopped) stop();
      else unlistenAlt = stop;
    });
    listen("noxium-outside-ui", () => {
      invoke("set_pointer", { cursor: "default" });
      previousPress = 0;
    }).then((stop) => {
      if (stopped) stop();
      else unlistenOutside = stop;
    });
    listen("noxium-outside-click", () => {
      document.dispatchEvent(new CustomEvent("noxium-outside-click"));
    }).then((stop) => {
      if (stopped) stop();
      else unlistenClick = stop;
    });
    listen("noxium-shift", ({ payload }) => setShift(Boolean(payload))).then((stop) => {
      if (stopped) stop();
      else unlistenShift = stop;
    });
    return () => {
      stopped = true;
      unlistenAlt?.();
      unlistenOutside?.();
      unlistenClick?.();
      unlistenShift?.();
      setShift(false);
    };
  }, []);

  return (
    <main className="flex flex-col w-dvw h-dvh" onContextMenu={(event) => event.preventDefault()}>
      <div
        className="manager-hide flex flex-1 min-h-0 items-center pl-4"
        data-hidden={managerOpen}
        inert={managerOpen}
        style={{ "--hide-x": "-1.5rem", "--hide-origin": "left center" }}
      >
        <Sidebar
          registry={registry.current}
          value={state.activeId}
          onChange={handleSidebarClick}
          onContextTab={handleSidebarContext}
          selectedIds={explorerOpen ? [...openedTabIds, ...detachedOpenIds, "nav-explorer"] : [...openedTabIds, ...detachedOpenIds]}
          tabs={state.mode === "executor" ? executorTabs : externalTabs}
        />
      </div>
      <div
        className="manager-hide flex justify-center w-full h-fit py-4"
        data-hidden={managerOpen}
        inert={managerOpen}
        style={{ "--hide-y": "1rem", "--hide-origin": "center bottom", "--hide-delay": "60ms" }}
      >
        <Switcher registry={registry.current} value={state.mode} onChange={changeMode} />
      </div>
      <Tab
        registry={registry.current}
        onRegisterCloseTab={registerPanelCloseRequest}
        onCloseTabStart={closePanelTab}
        mode={state.mode}
        open={Boolean(activeTab) && !searchOpen && !managerOpen}
        category={activeCategory}
        title={activeTab?.tooltip?.toLowerCase()}
        onClose={closeAllTabs}
        tabs={displayedTabs}
        activeId={activeTab?.id}
        onSelectTab={activatePanelTab}
        values={values}
        onValueChange={setValue}
        onAction={handleAction}
        focus={focusRequest}
        binds={binds}
        onBind={changeBind}
        onRestoreDefaults={restoreFeatureDefaults}
        onDetachTab={detachTab}
        onMoveTab={moveTab}
      />
      {detached.filter((panel) => panel.mode === state.mode).map((panel) => {
        const panelTabs = panel.tabIds.map((id) => allTabs.find((tab) => tab.id === id)).filter(Boolean);
        const panelActive = panelTabs.find((tab) => tab.id === panel.activeId) ?? panelTabs[panelTabs.length - 1] ?? null;
        return (
          <Tab
            key={panel.id}
            panelId={panel.id}
            adoptDrag={panel.adopt}
            registry={registry.current}
            open={panel.open && !managerOpen}
            mode={panel.mode}
            category={panelActive?.category ?? panel.mode}
            title={panelActive?.tooltip?.toLowerCase()}
            tabs={panelTabs}
            activeId={panelActive?.id}
            onSelectTab={(id) => setDetached((list) => list.map((item) => item.id === panel.id ? { ...item, activeId: id } : item))}
            onCloseTabStart={(id) => removeDetachedTab(panel.id, id)}
            onClose={() => setDetached((list) => list.map((item) => item.id === panel.id ? { ...item, open: false } : item))}
            onDetachTab={detachTab}
            onMoveTab={moveTab}
            values={values}
            onValueChange={setValue}
            onAction={handleAction}
            focus={focusRequest}
            binds={binds}
            onBind={changeBind}
            onRestoreDefaults={restoreFeatureDefaults}
          />
        );
      })}
      <Explorer registry={registry.current} open={explorerOpen && !managerOpen} onClose={() => setExplorerOpen(false)} />
      <input
        ref={configPicker}
        type="file"
        accept=".json,.jsonc,application/json"
        hidden
        onChange={handleConfigFile}
      />
      <Search
        open={searchOpen && !managerOpen}
        items={searchItems}
        onSelect={goToSearchEntry}
        onDismiss={() => dispatch({ type: "closeSearch" })}
      />
      <Modal
        open={Boolean(savePrompt)}
        host={savePrompt?.host}
        title="save config"
        description="name this config"
        onClose={() => setSavePrompt(null)}
        actions={[
          { label: "Cancel", variant: "secondary", onClick: () => setSavePrompt(null) },
          { label: "Save", onClick: confirmSaveConfig },
        ]}
      >
        <input
          data-autofocus
          value={savePrompt?.name ?? ""}
          placeholder={savePrompt?.fallback}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            const name = event.target.value;
            setSavePrompt((current) => (current ? { ...current, name } : current));
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            confirmSaveConfig();
          }}
          className="h-7 w-full min-w-0 rounded-md border-2 border-stroke bg-toolbar px-2.5 text-xs text-text-white caret-text-white outline-none placeholder:text-text-white/40"
        />
      </Modal>
      <Modal
        open={Boolean(configAction)}
        host={configAction?.host}
        title={configAction?.kind === "delete" ? "delete config" : "overwrite config"}
        description={
          configAction?.kind === "delete"
            ? `delete "${configAction?.name}"? this cannot be undone.`
            : `replace "${configAction?.name}" with your current settings?`
        }
        onClose={() => setConfigAction(null)}
        actions={[
          { label: "cancel", variant: "secondary", onClick: () => setConfigAction(null) },
          { label: configAction?.kind === "delete" ? "delete" : "overwrite", onClick: confirmConfigAction },
        ]}
      />
      <Modal
        open={resetConfirm}
        title="restore defaults"
        description="are you sure you want to restore config defaults?"
        onClose={() => setResetConfirm(false)}
        actions={[
          { label: "cancel", variant: "secondary", onClick: () => setResetConfirm(false) },
          { label: "restore", onClick: confirmRestoreDefaults },
        ]}
      />
      <ManagerWindow open={managerOpen} onClose={() => setManagerOpen(false)} onAction={handleManagerAction} />
      <Notifications />
    </main>
  );
}

export default App;
