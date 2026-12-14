import { useState } from "react";
import { IconChevronDown } from "@tabler/icons-react";
import { externalTabs, globalTabs } from "../utils/tabs";
import { BindPicker } from "./BindPicker";
import { Button } from "./Button";
import { ColorPicker } from "./ColorPicker";
import { Divider } from "./Divider";
import { PanelSearch, Stack } from "./FeatureGrid";
import { group } from "../utils/features";
import { Dropdown } from "./Dropdown";
import { MiniSwitcher } from "./MiniSwitcher";
import { NotificationCard } from "./Notifications";
import { PlayerList } from "./PlayerList";
import { SearchDemo } from "./SearchDemo";
import { Slider } from "./Slider";
import { Switch } from "./Switch";
import { TextField } from "./TextField";
import { ThemePreview } from "./ThemePreview";
import { TooltipBubble } from "./Tooltip";

const options = [
    { value: "one", label: "option one" },
    { value: "two", label: "option two" },
    { value: "three", label: "option three" },
];

const noop = () => {};
const stubs = { read: () => undefined, write: noop, flag: () => false };
const themeItems = [
    { kind: "project", id: "demo-theme-dark", label: "limnixz.noxdark" },
    { kind: "project", id: "demo-theme-light", label: "limnixz.noxlight" },
];
const listItems = [
    { kind: "component", id: "demo-component-a", label: "Toggle" },
    { kind: "component", id: "demo-component-b", label: "Slider" },
    { kind: "component", id: "demo-component-c", label: "Dropdown" },
];
const tokenItem = { kind: "color-token", id: "demo-color-token", label: "accent", token: "--color-accent" };
const panelItem = group("demo-panel", "panel", [{ kind: "info", id: "demo-panel-info", label: "info", value: "value" }]);

export const componentVariants = {
    "component-toggle": [
        { value: "large", label: "large" },
        { value: "small", label: "small" },
    ],
    "component-slider": [
        { value: "large", label: "large" },
        { value: "small", label: "small" },
    ],
    "component-dropdown": [
        { value: "large", label: "large" },
        { value: "small", label: "small" },
    ],
    "component-text": [
        { value: "large", label: "large" },
        { value: "small", label: "small" },
    ],
    "component-color": [
        { value: "large", label: "large" },
        { value: "small", label: "small" },
    ],
    "component-button": [
        { value: "primary", label: "primary" },
        { value: "secondary", label: "secondary" },
        { value: "disabled", label: "disabled" },
    ],
    "component-bind": [
        { value: "bound", label: "bound" },
        { value: "conflict", label: "conflict" },
        { value: "unbound", label: "unbound" },
    ],
    "component-notification": [
        { value: "default", label: "default" },
        { value: "error", label: "error" },
    ],
};

export function ComponentDemo({ id, variant }) {
    const [toggle, setToggle] = useState(true);
    const [slider, setSlider] = useState(40);
    const [dropdown, setDropdown] = useState("one");
    const [text, setText] = useState("");
    const [color, setColor] = useState("#2349b8");
    const [tint, setTint] = useState("#5b86ffcc");
    const [players, setPlayers] = useState(["player"]);
    const [tab, setTab] = useState("one");
    const [query, setQuery] = useState("");
    const [theme, setTheme] = useState(themeItems[0].id);
    const [listed, setListed] = useState(listItems[0].id);
    const [fallbackToken, setFallbackToken] = useState("#2349b8");
    const [bindValues, setBindValues] = useState({ bound: "f", conflict: "r", unbound: -1 });
    const [listeningBind, setListeningBind] = useState(null);
    const [switcherOpen, setSwitcherOpen] = useState(true);
    const [switcherMode, setSwitcherMode] = useState("external");
    const [sidebarTab, setSidebarTab] = useState("nav-combat");
    const [menuSelected, setMenuSelected] = useState(0);
    const [panelValues, setPanelValues] = useState({});

    const disabledTabs = ["nav-remotespy", "nav-marketplace"];
    const menuItems = ["turn on", "add bind", "reset to default"];
    const shadow = "shadow-[0_8px_24px_rgba(0,0,0,0.45)]";

    switch (id) {
        case "component-toggle":
            return variant === "small" ? (
                <Switch size="sm" label="small toggle" checked={toggle} onChange={setToggle} />
            ) : (
                <Switch label="toggle" checked={toggle} onChange={setToggle} />
            );
        case "component-slider":
            return variant === "small" ? (
                <Slider size="sm" label="small slider" min={0} max={100} step={1} value={slider} onChange={setSlider} />
            ) : (
                <Slider label="slider" min={0} max={100} step={1} value={slider} onChange={setSlider} />
            );
        case "component-dropdown":
            return variant === "small" ? (
                <Dropdown size="sm" label="small dropdown" options={options} value={dropdown} onChange={setDropdown} />
            ) : (
                <Dropdown label="dropdown" options={options} value={dropdown} onChange={setDropdown} />
            );
        case "component-text":
            return variant === "small" ? (
                <TextField size="sm" label="small text input" placeholder="type here" value={text} onChange={setText} />
            ) : (
                <TextField label="text input" placeholder="type here" value={text} onChange={setText} />
            );
        case "component-color":
            return variant === "small" ? (
                <ColorPicker size="sm" alpha label="small color picker" value={tint} onChange={setTint} />
            ) : (
                <ColorPicker label="color picker" value={color} onChange={setColor} />
            );
        case "component-list":
            return <PlayerList label="player list" value={players} onChange={setPlayers} />;
        case "component-mini-switcher":
            return <MiniSwitcher options={["one", "two", "three"]} value={tab} onChange={setTab} />;
        case "component-button":
            if (variant === "secondary") {
                return (
                    <Button variant="secondary" className="h-7">
                        secondary
                    </Button>
                );
            }
            if (variant === "disabled") {
                return (
                    <Button className="h-7" disabled>
                        disabled
                    </Button>
                );
            }
            return <Button className="h-7">button</Button>;
        case "component-bind": {
            const key = variant === "conflict" ? "conflict" : variant === "unbound" ? "unbound" : "bound";
            return (
                <BindPicker
                    value={bindValues[key]}
                    conflict={key === "conflict"}
                    listening={listeningBind === key}
                    onStart={() => setListeningBind(key)}
                    onCommit={(next) => {
                        setBindValues((current) => ({ ...current, [key]: next }));
                        setListeningBind(null);
                    }}
                    onCancel={() => setListeningBind(null)}
                />
            );
        }
        case "component-info":
            return (
                <div className="flex flex-col gap-0.5">
                    <span className="text-xs text-text-white/60">info</span>
                    <span className="text-xs text-text-white">value</span>
                </div>
            );
        case "component-divider":
            return <Divider className="w-full" />;
        case "component-tooltip":
            return <TooltipBubble>tooltip</TooltipBubble>;
        case "component-notification":
            return variant === "error" ? (
                <NotificationCard title="something went wrong" message="this is how an error notification looks" error="demo error" duration={0} preview onDismiss={noop} onCopyError={noop} />
            ) : (
                <NotificationCard title="notification" message="this is how a notification looks" duration={0} preview onDismiss={noop} />
            );
        case "component-search":
            return <SearchDemo />;
        case "component-switcher":
            return (
                <div className="flex w-fit max-w-full flex-col items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setSwitcherOpen((open) => !open)}
                        className="flex cursor-pointer items-center justify-center rounded-full border-2 border-stroke bg-toolbar px-3 py-1.25 text-text-white shadow-[0_2px_8px_1px_rgba(0,0,0,0.27)] transition-colors hover:bg-hover"
                    >
                        <IconChevronDown size="1.125rem" stroke={1.8} className={`transition-transform duration-200 ${switcherOpen ? "" : "-rotate-90"}`} />
                    </button>
                    {switcherOpen && (
                        <div className={`flex h-fit max-w-full flex-nowrap items-center justify-center gap-2 rounded-full border-2 border-stroke bg-toolbar px-3 py-2.5 ${shadow}`}>
                            {["external", "executor"].map((mode) => (
                                <button
                                    key={mode}
                                    type="button"
                                    onClick={() => setSwitcherMode(mode)}
                                    className={`inline-flex h-7.5 w-fit shrink-0 cursor-pointer items-center rounded-2xl px-3 py-0 text-base whitespace-nowrap transition-colors duration-175 ease-slow ${
                                        switcherMode === mode ? "bg-tb-button text-text-black" : "text-text-white/60 hover:bg-hover hover:text-text-white"
                                    }`}
                                >
                                    {mode}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            );
        case "component-sidebar": {
            const renderTab = (tab) => {
                const Icon = tab.icon;
                const active = sidebarTab === tab.id;
                const disabled = disabledTabs.includes(tab.id);
                return (
                    <button
                        key={tab.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => setSidebarTab(tab.id)}
                        className={`relative block rounded-full p-1 transition-colors duration-175 ease-slow ${
                            active
                                ? "cursor-pointer bg-tb-button text-text-black"
                                : disabled
                                  ? "cursor-not-allowed text-text-white/30"
                                  : "cursor-pointer text-text-white hover:bg-hover"
                        }`}
                    >
                        <Icon strokeWidth={2} className="size-5.5" />
                    </button>
                );
            };
            return (
                <div className={`flex w-fit flex-col gap-2 rounded-full border-2 border-stroke bg-toolbar px-1 py-1.5 ${shadow}`}>
                    {externalTabs.map(renderTab)}
                    <Divider />
                    {globalTabs.map((tab, index) => (tab.divider ? <Divider key={`divider-${index}`} /> : renderTab(tab)))}
                </div>
            );
        }
        case "component-context-menu":
            return (
                <div className={`flex w-fit min-w-32 flex-col gap-0.5 rounded-lg border-2 border-stroke bg-toolbar p-1 ${shadow}`}>
                    {menuItems.map((label, index) => (
                        <button
                            key={label}
                            type="button"
                            onClick={() => setMenuSelected(index)}
                            className={`flex h-6 cursor-pointer items-center rounded-sm px-2 text-left text-xs whitespace-nowrap transition-colors duration-175 ease-slow ${
                                menuSelected === index ? "bg-hover text-text-white" : "text-text-white/80 hover:bg-hover/60 hover:text-text-white"
                            }`}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            );
        case "component-modal":
            return (
                <div className={`flex w-80 max-w-full select-none flex-col gap-3 rounded-2xl border-3 border-stroke bg-toolbar p-4 ${shadow}`}>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm font-medium text-text-white">delete theme</span>
                        <span className="text-xs text-text-white/60">this cannot be undone.</span>
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                        <Button variant="secondary">cancel</Button>
                        <Button>delete</Button>
                    </div>
                </div>
            );
        case "component-tab-panel":
            return (
                <div className="flex h-72 w-full">
                    <ThemePreview interactive author="noxium" name="noxium dark" />
                </div>
            );
        case "component-panel":
            return (
                <div className="w-full max-w-60">
                    <Stack
                        direction="vertical"
                        sections={[panelItem]}
                        read={(id) => panelValues[id]}
                        write={(id, value) => setPanelValues((current) => ({ ...current, [id]: value }))}
                        flag={() => false}
                        ctx={{}}
                    />
                </div>
            );
        case "component-panel-search":
            return (
                <div className="w-full max-w-60">
                    <PanelSearch value={query} onChange={setQuery} placeholder="search..." />
                </div>
            );
        case "component-theme-item":
            return (
                <div className="w-full max-w-60">
                    <Stack direction="vertical" gap="0.25rem" sections={themeItems} {...stubs} ctx={{ selectedProject: theme, selectProject: (item) => setTheme(item.id) }} />
                </div>
            );
        case "component-list-item":
            return (
                <div className="w-full max-w-60">
                    <Stack direction="vertical" gap="0.25rem" sections={listItems} {...stubs} ctx={{ selectedComponent: listed, selectComponent: (item) => setListed(item.id) }} />
                </div>
            );
        case "component-color-token":
            return (
                <div className="w-full max-w-60" style={{ "--color-accent": fallbackToken }}>
                    <Stack
                        direction="vertical"
                        sections={[tokenItem]}
                        {...stubs}
                        ctx={{
                            selectedComponent: null,
                            selectComponent: noop,
                            tokenValue: () => fallbackToken,
                            setToken: (token, value) => setFallbackToken(value),
                        }}
                    />
                </div>
            );
        default:
            return null;
    }
}