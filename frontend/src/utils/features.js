const layout = (direction, sections) =>
    Array.isArray(direction)
        ? { direction: "vertical", sections: direction }
        : { direction: direction === "horizontal" ? "horizontal" : "vertical", sections: sections ?? [] };

export const group = (id, label, direction, sections) => ({ kind: "group", id, label, ...layout(direction, sections) });
export const subGroup = (direction, sections) => ({ kind: "subgroup", ...layout(direction, sections) });

const managerPanelWidth = "13rem";

const componentPanel = {
    widen: 4,
    fillContent: true,
    width: managerPanelWidth,
    bg: true,
    switcher: ["components", "colors"],
    animateSwitch: true,
};

const componentItems = [
    { kind: "component", id: "component-toggle", label: "Toggle" },
    { kind: "component", id: "component-slider", label: "Slider" },
    { kind: "component", id: "component-dropdown", label: "Dropdown" },
    { kind: "component", id: "component-text", label: "Text Input" },
    { kind: "component", id: "component-color", label: "Color Picker" },
    { kind: "component", id: "component-list", label: "Player List" },
    { kind: "component", id: "component-mini-switcher", label: "Mini Switcher" },
    { kind: "component", id: "component-button", label: "Button" },
    { kind: "component", id: "component-bind", label: "Bind Picker" },
    { kind: "component", id: "component-info", label: "Info" },
    { kind: "component", id: "component-divider", label: "Divider" },
    { kind: "component", id: "component-tooltip", label: "Tooltip" },
    { kind: "component", id: "component-notification", label: "Notification" },
    { kind: "component", id: "component-search", label: "Search" },
    { kind: "component", id: "component-switcher", label: "Switcher" },
    { kind: "component", id: "component-sidebar", label: "Sidebar" },
    { kind: "component", id: "component-context-menu", label: "Context Menu" },
    { kind: "component", id: "component-modal", label: "Modal" },
    { kind: "component", id: "component-tab-panel", label: "Tab Panel" },
    { kind: "component", id: "component-panel", label: "Panel" },
    { kind: "component", id: "component-panel-search", label: "Panel Search" },
    { kind: "component", id: "component-theme-item", label: "Theme Item" },
    { kind: "component", id: "component-list-item", label: "Component Item" },
    { kind: "component", id: "component-color-token", label: "Color Token" },
];

export const makeComponentsSection = (query = "") => {
    const text = query.trim().toLowerCase();
    const items = text ? componentItems.filter((item) => item.label.toLowerCase().includes(text)) : componentItems;
    return {
        ...componentPanel,
        search: "search...",
        ...group(
            "manager-components",
            "components",
            items.length
                ? [{ ...subGroup("vertical", items), gap: "0.25rem" }]
                : [{ kind: "placeholder", id: "component-none", label: "no matching components" }],
        ),
    };
};

export const componentsSection = makeComponentsSection();

export const componentPreviewSection = {
    grow: true,
    swapIn: true,
    fillContent: true,
    ...group("manager-component-preview", "preview", [{ kind: "component-preview", id: "manager-component-preview-body" }]),
};

export const componentPropertiesSection = {
    widen: 4,
    swapIn: true,
    fillContent: true,
    width: managerPanelWidth,
    bg: true,
    ...group("manager-component-properties", "properties", [{ kind: "component-properties", id: "manager-component-properties-body" }]),
};

const colorToken = (name, gradient = false, prefix = "color", label = name) => ({ kind: "color-token", id: `color-token-${label}`, label, token: `--${prefix}-${name}`, gradient });

const colorItems = [
    ...["text-white", "text-black", "stroke", "hover", "divider", "accent", "accent-stroke", "button-stroke"].map((name) => colorToken(name, true)),
    ...["toolbar", "tb-button", "button"].map((name) => colorToken(name, true, "background-image", `bg-${name}`)),
];

export const colorsSection = {
    ...componentPanel,
    footer: [
        { kind: "action", id: "saveTheme", label: "save", requires: "editable", className: "h-7" },
    ],
    ...group("manager-components", "components", [{ ...subGroup("vertical", colorItems), gap: "0.25rem" }]),
};

export const colorsGallery = { kind: "gallery", id: "manager-gallery", grow: true };

export const makeManagerSections = (themes = []) => {
    const byType = { dark: [], light: [], misc: [] };
    for (const t of themes) {
        const key = t.type === "light" ? "light" : t.type === "misc" ? "misc" : "dark";
        byType[key].push(t);
    }
    const sortGroup = (arr) => {
        const user = arr.filter((t) => !(t.locked ?? false)).sort((a, b) => a.name.localeCompare(b.name));
        const locked = arr.filter((t) => t.locked ?? false).sort((a, b) => a.name.localeCompare(b.name));
        return [...user, ...locked];
    };
    const toItems = (arr) =>
        sortGroup(arr).map((t) => ({ kind: "project", id: `manager-${t.identifier}`, label: t.name, locked: t.locked ?? false }));
    const sections = [];
    let first = true;
    for (const [type, label] of [["dark", "dark"], ["light", "light"], ["misc", "misc"]]) {
        const items = toItems(byType[type]);
        if (!items.length) continue;
        if (!first) sections.push({ kind: "divider-h", id: `divider-${type}` });
        first = false;
        sections.push({ kind: "info", id: `label-${type}`, label, value: "" });
        sections.push(...items);
    }
    const content = sections.length
        ? [{ ...subGroup("vertical", sections), gap: "0.25rem" }]
        : [{ kind: "placeholder", id: "manager-no-themes", label: "no themes\ncreate one with +" }];
    return [
        { widen: 4, width: managerPanelWidth, fillContent: true, bg: true, footer: [
            { kind: "action-secondary", id: "useTheme", label: "use theme", requires: "selection", className: "h-7" },
            { kind: "action-secondary", id: "importTheme", label: "import theme", className: "h-7" },
            { kind: "action-secondary", id: "openTheme", label: "open", requires: "openable", className: "h-7" },
            { kind: "action", id: "newTheme", label: "+", title: "new theme", icon: "plus", square: true },
        ], ...group("manager-themes", "themes", [
            { ...subGroup("vertical", content), gap: "0.25rem" },
        ]),},
        { grow: true, fillContent: true, ...group("manager-preview", "preview", [
            { kind: "preview", id: "manager-preview-empty", label: "no preview available\nselect a project to preview it" },
        ]) },
    ];
};

export const managerSections = makeManagerSections();

const aimParts = [
    { value: "Head", label: "head" },
    { value: "Torso", label: "torso" },
    { value: "ArmL", label: "left arm" },
    { value: "ArmR", label: "right arm" },
    { value: "LegL", label: "left leg" },
    { value: "LegR", label: "right leg" },
    { value: "Random", label: "random" },
    { value: "Most Visible", label: "most visible" },
];

const aimModes = [
    { value: "Camera", label: "camera" },
    { value: "Mouse", label: "mouse" },
    { value: "Silent", label: "silent" },
    { value: "SilentGrab", label: "silent grab" },
];

const aimTargets = [
    { value: "Mouse", label: "mouse" },
    { value: "Player", label: "player" },
    { value: "Hybrid", label: "hybrid" },
];

const validRange = (text) => {
    const match = /^(\d+)-(\d+)$/.exec(text);
    return Boolean(match) && Number(match[1]) <= Number(match[2]);
};

export const formatFeatureText = (text) => String(text ?? "")
    .replace(/\\n/g, "\n")
    .replace(/\\i/g, "    ");

export function apiDefaultTargets(item) {
    const targets = new Map();
    const visit = (entry) => {
        if (!entry || typeof entry !== "object") return;
        if (typeof entry.api === "string") {
            targets.set(entry.api, null);
        } else if (Array.isArray(entry.api) && entry.api[0]) {
            const [group, field = "enabled"] = entry.api;
            if (targets.get(group) !== null) {
                const fields = targets.get(group) ?? new Set();
                fields.add(field);
                targets.set(group, fields);
            }
        }
        visit(entry.alt);
        for (const child of entry.children ?? entry.sections ?? []) visit(child);
    };
    visit(item);
    return [...targets].map(([group, fields]) => ({ group, fields: fields ? [...fields] : null }));
}

const collectToggleKeys = (featureId, sections, keys) => {
    for (const item of sections) {
        if (item.kind === "subgroup") {
            collectToggleKeys(featureId, item.sections, keys);
            continue;
        }
        for (const toggle of [item, item.alt]) {
            if (toggle?.api && (!toggle.kind || toggle.kind === "toggle")) keys.push(`${featureId}.${toggle.id}`);
        }
    }
};

export const topLevelToggleKeys = () => {
    const keys = [];
    for (const [featureId, feature] of Object.entries(features)) {
        for (const column of feature.columns) {
            for (const section of column) {
                if (section.kind === "group") collectToggleKeys(featureId, section.sections, keys);
            }
        }
    }
    return keys;
};

export const features = {
    "nav-player": {
        columns: [
            [
                group("speedGroup", "speed", [
                    {
                        id: "walkSpeed",
                        label: "Walkspeed",
                        api: "walkspeed",
                        conflicts: ["velocitySpeed"],
                        children: [
                            { kind: "slider", id: "walkspeedValue", label: "speed", min: 0, max: 100, step: 1, value: 17.6, api: ["walkspeed", "speed"] },
                        ],
                    },
                    {
                        id: "velocitySpeed",
                        label: "Velocity Speed",
                        api: "velocityspeed",
                        children: [
                            { kind: "slider", id: "vspeedValue", label: "speed", min: 0, max: 200, step: 1, value: 80, api: ["velocityspeed", "speed"] },
                        ],
                    },
                ]),
                group("jumpGroup", "jump", [
                    {
                        id: "jumpHeight",
                        label: "JumpHeight",
                        api: "jumpheight",
                        alt: { id: "jumpPower", label: "JumpPower", api: "jumppower" },
                        altWhen: "useJumpPower",
                        sync: (next) => [["jumpOverride", next]],
                        children: [
                            {
                                kind: "slider",
                                id: "jumpHeightValue",
                                label: "Height",
                                min: 0,
                                max: 100,
                                step: 1,
                                value: 7,
                                api: ["jumpheight", "value"],
                                alt: { id: "jumpPowerValue", label: "Power", value: 100, api: ["jumppower", "value"] },
                            },
                            {
                                id: "useJumpPower",
                                label: "Use JumpPower",
                                api: ["usejumppower", "value"],
                                sync: (next, flag) => {
                                    const on = next ? flag("jumpHeight") : flag("jumpPower");
                                    return next ? [["jumpPower", on], ["jumpHeight", false]] : [["jumpHeight", on], ["jumpPower", false]];
                                },
                            },
                        ],
                    },
                    { kind: "hidden", id: "jumpOverride", api: "usejumppower" },
                    { id: "infiniteJump", label: "Infinite Jump", api: "infjump" },
                ]),
            ],
            [
                group("movementGroup", "movement", [
                    {
                        id: "fly",
                        label: "Fly",
                        api: "fly",
                        conflicts: ["velocitySpeed"],
                        children: [
                            { kind: "slider", id: "flySpeed", label: "Speed", min: 0, max: 500, step: 5, value: 140, api: ["fly", "speed"] },
                            { kind: "slider", id: "flyHover", label: "Hover", min: 0, max: 10, step: 0.1, value: 3.3, api: ["fly", "hover"] },
                        ],
                    },
                    { id: "clickTp", label: "Click TP", api: "clicktp" },
                    { id: "noclip", label: "Noclip", api: "noclip" },
                    {
                        id: "desync",
                        label: "Desync",
                        api: "desync",
                        children: [
                            { id: "desyncShowPosition", label: "show desynced position", api: ["desync", "show_position"], showWhen: { id: "desync", value: true, fallback: false } },
                        ],
                    },
                ]),
                group("positionGroup", "position", [
                    subGroup("horizontal", [
                        { kind: "action", id: "savePosition", label: "save position" },
                        { kind: "action-secondary", id: "returnToPosition", label: "teleport to saved position" },
                    ]),
                    {
                        id: "antiVoid",
                        label: "anti void",
                        api: ["anti_void", "enabled"],
                        children: [
                            { kind: "slider", id: "antiVoidDistance", label: "rescue distance", min: 0, max: 2000, step: 10, value: 100, unit: "studs", api: ["anti_void", "rescue_distance"] },
                        ],
                    },
                ]),
                group("miscGroup", "misc", [
                    {
                        id: "gravity",
                        label: "Gravity",
                        api: "gravity",
                        children: [
                            { kind: "slider", id: "gravityValue", label: "gravity", min: 0, max: 500, step: 1, value: 196, api: ["gravity", "value"] },
                        ],
                    },
                ]),
            ],
        ],
    },

    "nav-visual": {
        columns: [
            [
                group("espGroup", "esp", [
                    {
                        id: "esp",
                        label: "ESP",
                        api: "esp",
                        children: [
                            { kind: "dropdown", id: "espStyle", label: "Styles", options: [{ value: "2D_Box", label: "(2D) Box" }, { value: "3D_Box", label: "(3D) Box" }, { value: "2D_Camera", label: "(2D) Camera" }, { value: "Engine_Chams", label: "(Engine) Chams" }], value: "2D_Box", api: ["esp", "style"] },
                            { kind: "dropdown", id: "chamsStyle", label: "chams style", options: [{ value: "Wireframe", label: "Wireframe" }, { value: "Ghost", label: "Ghost" }], value: "Wireframe", api: ["chams", "style"], showWhen: { id: "espStyle", value: "Engine_Chams", fallback: "2D_Box" } },
                            { kind: "dropdown", id: "chamsColor", label: "chams color", options: [{ value: "Red", label: "red" }, { value: "Green", label: "green" }, { value: "Yellow", label: "yellow" }, { value: "Blue", label: "blue" }, { value: "Pink", label: "pink" }, { value: "Cyan", label: "cyan" }, { value: "Normal", label: "normal mesh colors" }], value: "Green", api: ["chams", "color"], showWhen: [{ id: "espStyle", value: "Engine_Chams", fallback: "2D_Box" }, { id: "chamsStyle", value: "Wireframe", fallback: "Wireframe" }] },
                            { id: "espStabilizer", label: "stabilizer", api: ["esp", "stabilizer"], showWhen: { id: "espStyle", value: "2D_Box", fallback: "2D_Box" } },
                            { id: "espSmoothing", label: "smoothing", api: ["esp", "smoothing"], showWhen: { id: "espStyle", value: "2D_Box", fallback: "2D_Box" } },
                            { kind: "slider", id: "espDistanceLimit", label: "distance limit", min: 0, max: 10000, step: 50, value: 0, unit: "studs", api: ["esp", "distance_limit_max"] },
                            { id: "espSkeleton", label: "skeleton", api: ["esp", "skeleton"], showWhen: { id: "espStyle", value: "2D_Box", fallback: "2D_Box" } },
                            { id: "espTracers", label: "tracers", api: ["esp", "tracers"] },
                            { kind: "dropdown", id: "espTracerOrigin", label: "tracer origin", options: [{ value: "Torso", label: "Torso" }, { value: "Camera", label: "Camera" }, { value: "Mouse", label: "Mouse" }], value: "Torso", api: ["esp", "tracer_origin"], showWhen: { id: "espTracers", value: true, fallback: false } },
                            { id: "espNameTags", label: "name tags", api: ["esp", "player_name"], showWhen: { id: "espStyle", value: "2D_Box", fallback: "2D_Box" } },
                            { id: "espHealthLabel", label: "health label", api: ["esp", "health_label"], showWhen: { id: "espStyle", value: "2D_Box", fallback: "2D_Box" } },
                            { id: "espHealthBars", label: "health bars", api: ["esp", "health_bar"], showWhen: { id: "espStyle", value: "2D_Box", fallback: "2D_Box" } },
                            { id: "espLocalPlayer", label: "local player", api: ["esp", "allow_localplayer"] },
                            { id: "espLocalTeam", label: "local team", api: ["esp", "allow_localplayer_team"] },
                            { id: "espFriendcheck", label: "friend check", api: ["esp", "friendcheck"] },
                            { id: "espHumanoids", label: "humanoids", api: ["esp", "humanoids"] },
                            { id: "espUniversalWhitelist", label: "use universal whitelist", api: ["whitelist", "esp_universal"] },
                            { kind: "list", id: "espWhitelist", label: "whitelist", placeholder: "add name...", api: ["whitelist", "esp"], sharedToggle: "espUniversalWhitelist", sharedList: "whitelistPlayers" },
                        ],
                    },
                ]),
                group("fovGroup", "fov circle", [
                    {
                        id: "fovCircle",
                        label: "FOV Circle",
                        api: "fovcircle",
                        children: [
                            { id: "fovCircleFill", label: "fill", on: true, api: ["fovcircle", "fill"] },
                            { kind: "slider", id: "fovCircleFillTransparency", label: "fill transparency", min: 0, max: 100, step: 1, value: 85, unit: "%", api: ["fovcircle", "fill_transparency"] },
                            { kind: "slider", id: "fovCircleRadius", label: "radius", min: 10, max: 400, step: 10, value: 220, unit: "px", api: ["fovcircle", "radius"] },
                            { kind: "slider", id: "fovCircleThickness", label: "thickness", min: 1, max: 10, step: 1, value: 2, unit: "px", api: ["fovcircle", "thickness"] },
                            { kind: "color", id: "fovCircleColor", label: "color", value: "#ffffff", api: ["fovcircle", "color"], noGradient: true, noTokens: true },
                        ],
                    },
                ]),
            ],
            [
                group("radarGroup", "radar", [
                    {
                        id: "radar", label: "Radar", api: "radar", children: [
                            { kind: "dropdown", id: "radarShape", label: "shape", options: [{ value: "Square", label: "square" }, { value: "Circle", label: "circle" }], value: "Square", api: ["radar", "shape"] },
                            { kind: "dropdown", id: "radarTargetDisplay", label: "target display", options: [{ value: "2D_Dot", label: "2d dot" }, { value: "3D_Parts", label: "3d parts" }], value: "3D_Parts", api: ["radar", "target_display"] },
                            { kind: "slider", id: "radarSize", label: "size", min: 80, max: 350, step: 10, value: 150, unit: "px", api: ["radar", "size"] },
                            { id: "radarPlayers", label: "players", api: ["radar", "players"] },
                            { id: "radarUniversalWhitelist", label: "use universal whitelist", api: ["whitelist", "radar_universal"] },
                            { id: "radarPlayerGlow", label: "player glow", api: ["radar", "player_glow"], showWhen: { id: "radarTargetDisplay", value: "3D_Parts", fallback: "3D_Parts" } },
                            { id: "radarLocalTeam", label: "team check", api: ["radar", "allow_localplayer_team"] },
                            { id: "radarHumanoids", label: "humanoids", api: ["radar", "humanoids"] },
                            { id: "radarBuildings", label: "buildings", api: ["radar", "buildings"] },
                            { id: "radarSetRoofOpacity", label: "fade roofs", api: ["radar", "set_roof_opacity"] },
                            { kind: "slider", id: "radarRoofOpacity", label: "roof opacity", min: 0, max: 100, step: 1, value: 20, unit: "%", api: ["radar", "roof_opacity"] },
                        ],
                    },
                ]),
                group("cameraGroup", "camera", [
                    {
                        id: "fov",  
                        label: "Field of View",
                        api: "fov",
                        children: [
                            { kind: "slider", id: "fovValue", label: "FOV", min: 1, max: 120, step: 1, value: 70, api: ["fov", "value"] },
                        ],
                    },
                    {
                        id: "freecam",
                        label: "Freecam",
                        api: "freecam",
                        children: [
                            { kind: "slider", id: "freecamSpeed", label: "speed", min: 0, max: 500, step: 5, value: 100, api: ["freecam", "speed"] },
                        ],
                    },
                    {
                        id: "spectate",
                        label: "Spectate",
                        api: "spectate",
                        children: [
                            { kind: "dropdown", id: "spectatePlayer", label: "player", options: "players", value: "", api: ["spectate", "username"] },
                        ],
                    },
                    { id: "unlockedZoom", label: "Unlocked Zoom", api: "unlockedcamerazoom" },
                ]),
                group("worldGroup", "world", [
                    { id: "fullbright", label: "Fullbright", api: "fullbright" },
                    { id: "noFog", label: "No Fog", api: "nofog" },
                ]),
            ],
        ],
    },

    "nav-combat": {
        columns: [
            [
                group("aimbotGroup", "aimbot", [
                    {
                        id: "aimbot",
                        label: "Aimbot",
                        api: "aimbot",
                        children: [
                            { kind: "dropdown", id: "aimbotPart", label: "part", options: aimParts, value: "Head", api: ["aimbot", "part"] },
                            { kind: "dropdown", id: "aimbotMode", label: "mode", options: aimModes, value: "Camera", api: ["aimbot", "mode"] },
                            { kind: "dropdown", id: "aimbotClosestTo", label: "closest to", options: aimTargets, value: "Mouse", api: ["aimbot", "closest_to"] },
                            { id: "aimbotLockOn", label: "lock on", on: true, api: ["aimbot", "lock_on"] },
                            { id: "aimbotTeamcheck", label: "team check", api: ["aimbot", "teamcheck"] },
                            { id: "aimbotFriendcheck", label: "friend check", api: ["aimbot", "friendcheck"] },
                            { id: "aimbotAlivecheck", label: "alive check", api: ["aimbot", "alivecheck"] },
                            { id: "aimbotWallcheck", label: "wall check", api: ["aimbot", "wallcheck"] },
                            { id: "aimbotForcefieldcheck", label: "forcefield check", api: ["aimbot", "forcefieldcheck"] },
                            { id: "aimbotHumanoids", label: "humanoids", api: ["aimbot", "humanoids"] },
                            { id: "aimbotUniversalWhitelist", label: "use universal whitelist", api: ["whitelist", "aimbot_universal"] },
                            { kind: "list", id: "aimbotWhitelist", label: "whitelist", placeholder: "add name...", api: ["whitelist", "aimbot"], sharedToggle: "aimbotUniversalWhitelist", sharedList: "whitelistPlayers" },
                        ],
                    },
                ]),
                group("whitelistGroup", "whitelist", [
                    { kind: "list", id: "whitelistPlayers", label: "universal list", placeholder: "add name...", api: ["whitelist", "players"] },
                ]),
            ],
            [
                group("triggerbotGroup", "triggerbot", [
                    {
                        id: "triggerbot",
                        label: "Triggerbot",
                        api: "triggerbot",
                        children: [
                            { kind: "slider", id: "triggerbotDelay", label: "delay", min: 0, max: 500, step: 1, value: 1, unit: "ms", api: ["triggerbot", "delay"] },
                            { id: "triggerbotRandomDelay", label: "random delay", api: ["triggerbot", "randomized_delay"] },
                            { kind: "text", id: "triggerbotDelayRange", label: "delay range", placeholder: "1-28", validate: validRange, api: ["triggerbot", "randomized_delay_range"], showWhen: { id: "triggerbotRandomDelay", value: true, fallback: false } },
                            { id: "triggerbotRandomReaction", label: "random reaction", api: ["triggerbot", "randomized_reaction_time"] },
                            { kind: "text", id: "triggerbotReactionRange", label: "reaction range", placeholder: "128-210", validate: validRange, api: ["triggerbot", "randomized_reaction_time_range"], showWhen: { id: "triggerbotRandomReaction", value: true, fallback: false } },
                            { id: "triggerbotShareAimbotChecks", label: "share aimbot checks", api: ["triggerbot", "share_aimbot_checks"] },
                            { id: "triggerbotTeamcheck", label: "team check", api: ["triggerbot", "teamcheck"], showWhen: { id: "triggerbotShareAimbotChecks", value: false, fallback: false } },
                            { id: "triggerbotFriendcheck", label: "friend check", api: ["triggerbot", "friendcheck"], showWhen: { id: "triggerbotShareAimbotChecks", value: false, fallback: false } },
                            { id: "triggerbotAlivecheck", label: "alive check", api: ["triggerbot", "alivecheck"], showWhen: { id: "triggerbotShareAimbotChecks", value: false, fallback: false } },
                            { id: "triggerbotWallcheck", label: "wall check", api: ["triggerbot", "wallcheck"], showWhen: { id: "triggerbotShareAimbotChecks", value: false, fallback: false } },
                            { id: "triggerbotForcefieldcheck", label: "forcefield check", api: ["triggerbot", "forcefieldcheck"], showWhen: { id: "triggerbotShareAimbotChecks", value: false, fallback: false } },
                            { id: "triggerbotHumanoids", label: "humanoids", api: ["triggerbot", "humanoids"], showWhen: { id: "triggerbotShareAimbotChecks", value: false, fallback: false } },
                        ],
                    },
                ]),
                group("hitboxGroup", "hitbox expander", [
                    {
                        id: "hitboxExpander",
                        label: "Hitbox Expander",
                        api: "hitboxexpander",
                        children: [
                            { kind: "slider", id: "hitboxSize", label: "size", min: 1, max: 20, step: 0.5, value: 4, unit: "x", api: ["hitboxexpander", "size"] },
                            { id: "hitboxFriendcheck", label: "friend check", api: ["hitboxexpander", "friendcheck"] },
                            { id: "hitboxLocalPlayer", label: "local player", api: ["hitboxexpander", "allow_localplayer"] },
                            { id: "hitboxLocalTeam", label: "local team", api: ["hitboxexpander", "allow_localplayer_team"] },
                            { id: "hitboxHumanoids", label: "humanoids", api: ["hitboxexpander", "humanoids"] },
                            { id: "hitboxUniversalWhitelist", label: "use universal whitelist", api: ["whitelist", "hitboxexpander_universal"] },
                            { kind: "list", id: "hitboxWhitelist", label: "whitelist", placeholder: "add name...", api: ["whitelist", "hitboxexpander"], sharedToggle: "hitboxUniversalWhitelist", sharedList: "whitelistPlayers" },
                        ],
                    },
                ]),
            ],
        ],
    },

    "nav-info": {
        columns: [
            [
                group("creditsGroup", "credits", [
                    { kind: "info", id: "falrux", label: "@yeenrux (Falrux)\\n\\ibackend developer | site developer | feature suggestions" },
                    { kind: "info", id: "limnixz", label: "@limnixz (limnixz)\\n\\iui/ux designer| ui/ux developer | feature suggestions" },
                    { kind: "info", id: "needrose", label: "@needrose (needrose)\\n\\isite developer | feature suggestions" },
                    { kind: "info", id: "doggowarrior", label: "@doggowarrior14252672 (doggowarrior)\\n\\ibackend contributor | feature suggestions" },
                ]),

                group("testGroup", "tests", [
                    subGroup("horizontal", [
                        { kind: "action", id: "testNotification", label: "test notification" },
                        { kind: "action", id: "testErrorNotification", label: "test error notification" },
                    ]),
                    { kind: "color", id: "testColor", label: "color picker", value: "#5b86ff" },
                    { kind: "list", id: "testList", label: "player list", placeholder: "add player" },
                    { kind: "dropdown", id: "testDropdown", label: "dropdown", options: [{ value: "option1", label: "option 1" }, { value: "option2", label: "option 2" }], value: "option1" },
                    { kind: "toggle", id: "testToggle", label: "toggle", on: true },
                    { kind: "slider", id: "testSlider", label: "slider", min: 1, max: 20, step: 0.5, value: 4, unit: "px"},
                    { kind: "text", id: "testText", label: "child element/text", placeholder: "add text..." },
                    {
                        kind: "toggle",
                        id: "testTogglec",
                        label: "toggle with children",
                        "children": [
                            { kind: "text", id: "testTextc", label: "child element/text", placeholder: "add text..." },
                            { kind: "toggle", id: "testChildToggle", label: "child element/toggle", on: true },
                            { kind: "list", id: "testList", label: "child player list", placeholder: "add player" },
                            { kind: "dropdown", id: "testDropdown", label: "child element/dropdown", options: [{ value: "option1", label: "option 1" }, { value: "option2", label: "option 2" }], value: "option1" },
                            { kind: "color", id: "testChildColor", label: "child element/color", value: "#ffffff" },
                        ]
                    },
                ]),
            ],
        ],
    },

    "nav-settings": {
        columns: [
            [
                group("themeGroup", "theme", [
                    { kind: "action", id: "openManager", label: "open theme manager" },
                    // { kind: "toggle", id: "themeAuto", label: "use system theme", on: false},
                    // { kind: "toggle", id: "themeTabDots", label: "disable dots in tabs", on: true },
                    // { kind: "toggle", id: "themeDots", label: "disable dots in theme manager", on: false, altWhen: "themeAuto" },
                    // { kind: "dropdown", id: "activeTheme", label: "active theme", options: ["auto"], value: "auto" },
                ]),
                group("settingsGroup", "config", [
                    subGroup("horizontal", [
                        { kind: "action", id: "showConfig", label: "show config folder" },
                        { kind: "action", id: "importConfig", label: "import & use config" },
                        { kind: "action", id: "importSaveConfig", label: "import & save config" },
                    ]),
                    subGroup("horizontal", [
                        { kind: "action", id: "disableAll", label: "disable all" },
                        { kind: "action", id: "resetSettings", label: "restore defaults" },
                        { kind: "action", id: "openNoxFolder", label: "open noxium folder" },
                    ]),
                    { kind: "dropdown", id: "active config", label: "active config", options: "configs", value: "none" },
                        subGroup("horizontal", [
                            { kind: "action", id: "saveConfig", label: "save config" },
                            { kind: "action", id: "overwriteConfig", label: "overwrite active config" },
                            { kind: "action", id: "deleteConfig", label: "delete active config" },
                        ]),
                ]),
                group("panelsGroup", "panels", [
                    { kind: "toggle", id: "panelCollision", label: "panel collision" },
                    {
                        kind: "toggle",
                        id: "createTabOnClick",
                        label: "create tab on click",
                        on: true,
                        children: [
                            {
                                kind: "dropdown",
                                id: "tabCreation",
                                label: "tab creation",
                                options: [
                                    { value: "left", label: "left click" },
                                    { value: "right", label: "right click" },
                                ],
                                value: "right",
                            },
                        ],
                    },
                ]),
                group("sInfoGroup", "info", [
                    { kind: "info", id: "sInfo", label: "more settings will be added later, themes, etc." },
                ])
            ]
        ],
    },
};
