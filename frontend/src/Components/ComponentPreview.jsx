import { useState } from "react";
import { BindPicker } from "./BindPicker";
import { Button } from "./Button";
import { ColorPicker } from "./ColorPicker";
import { Divider } from "./Divider";
import { Dropdown } from "./Dropdown";
import { MiniSwitcher } from "./MiniSwitcher";
import { NotificationCard } from "./Notifications";
import { PlayerList } from "./PlayerList";
import { SearchDemo as InteractiveSearchDemo } from "./SearchDemo";
import { Slider } from "./Slider";
import { StaticContextMenu, StaticModal, StaticSidebar, StaticSwitcher } from "./StaticWindows";
import { Switch } from "./Switch";
import { TextField } from "./TextField";
import { TooltipBubble } from "./Tooltip";

const options = [
    { value: "one", label: "option one" },
    { value: "two", label: "option two" },
    { value: "three", label: "option three" },
];

const noop = () => {};

function Variant({ label, wide = false, children }) {
    return (
        <div className={`flex min-w-0 flex-col items-start gap-2 ${wide ? "w-full max-w-xs" : ""}`}>
            <span className="text-xs text-text-white/60">{label}</span>
            {children}
        </div>
    );
}

function ToggleDemo() {
    const [on, setOn] = useState(true);
    return (
        <>
            <Variant label="default">
                <Switch label="toggle" checked={on} onChange={setOn} />
            </Variant>
            <Variant label="small">
                <Switch size="sm" label="small toggle" checked={on} onChange={setOn} />
            </Variant>
        </>
    );
}

function SliderDemo() {
    const [value, setValue] = useState(40);
    return (
        <>
            <Variant label="default" wide>
                <Slider label="slider" min={0} max={100} step={1} value={value} onChange={setValue} />
            </Variant>
            <Variant label="small" wide>
                <Slider size="sm" label="small slider" min={0} max={100} step={1} value={value} onChange={setValue} />
            </Variant>
        </>
    );
}

function DropdownDemo() {
    const [value, setValue] = useState("one");
    return (
        <>
            <Variant label="default" wide>
                <Dropdown label="dropdown" options={options} value={value} onChange={setValue} />
            </Variant>
            <Variant label="small" wide>
                <Dropdown size="sm" label="small dropdown" options={options} value={value} onChange={setValue} />
            </Variant>
        </>
    );
}

function TextDemo() {
    const [value, setValue] = useState("");
    return (
        <>
            <Variant label="default" wide>
                <TextField label="text input" placeholder="type here" value={value} onChange={setValue} />
            </Variant>
            <Variant label="small" wide>
                <TextField size="sm" label="small text input" placeholder="type here" value={value} onChange={setValue} />
            </Variant>
        </>
    );
}

function ColorDemo() {
    const [color, setColor] = useState("#2349b8");
    const [tint, setTint] = useState("#5b86ffcc");
    return (
        <>
            <Variant label="default" wide>
                <ColorPicker label="color picker" value={color} onChange={setColor} />
            </Variant>
            <Variant label="small with transparency" wide>
                <ColorPicker size="sm" alpha label="transparent color" value={tint} onChange={setTint} />
            </Variant>
        </>
    );
}

function ListDemo() {
    const [players, setPlayers] = useState(["player"]);
    return (
        <Variant label="default" wide>
            <PlayerList label="player list" value={players} onChange={setPlayers} />
        </Variant>
    );
}

function MiniSwitcherDemo() {
    const [tab, setTab] = useState("one");
    return (
        <Variant label="default">
            <MiniSwitcher options={["one", "two", "three"]} value={tab} onChange={setTab} />
        </Variant>
    );
}

function ButtonDemo() {
    return (
        <>
            <Variant label="primary">
                <Button className="h-7">button</Button>
            </Variant>
            <Variant label="secondary">
                <Button variant="secondary" className="h-7">
                    secondary
                </Button>
            </Variant>
            <Variant label="disabled">
                <Button className="h-7" disabled>
                    disabled
                </Button>
            </Variant>
        </>
    );
}

function BindDemo() {
    return (
        <>
            <Variant label="bound">
                <BindPicker value="f" onStart={noop} onCommit={noop} onCancel={noop} />
            </Variant>
            <Variant label="conflict">
                <BindPicker value="r" conflict onStart={noop} onCommit={noop} onCancel={noop} />
            </Variant>
            <Variant label="unbound">
                <BindPicker value={-1} onStart={noop} onCommit={noop} onCancel={noop} />
            </Variant>
        </>
    );
}

function InfoDemo() {
    return (
        <Variant label="default">
            <div className="flex flex-col gap-0.5">
                <span className="text-xs text-text-white/60">info</span>
                <span className="text-xs text-text-white">value</span>
            </div>
        </Variant>
    );
}

function DividerDemo() {
    return (
        <Variant label="default" wide>
            <Divider className="w-full" />
        </Variant>
    );
}

function TooltipDemo() {
    return (
        <Variant label="default">
            <TooltipBubble>tooltip</TooltipBubble>
        </Variant>
    );
}

function NotificationDemo() {
    return (
        <Variant label="default" wide>
            <div className="w-full">
                <NotificationCard title="notification" message="this is how a notification looks" duration={0} preview onDismiss={noop} />
            </div>
        </Variant>
    );
}

function SearchDemo() {
    return (
        <div className="flex w-full min-w-0 flex-col items-start gap-2">
            <span className="text-xs text-text-white/60">default</span>
            <InteractiveSearchDemo />
        </div>
    );
}

function SwitcherDemo() {
    return (
        <Variant label="default">
            <StaticSwitcher />
        </Variant>
    );
}

function SidebarDemo() {
    return (
        <Variant label="default">
            <StaticSidebar />
        </Variant>
    );
}

function ContextMenuDemo() {
    return (
        <Variant label="default">
            <StaticContextMenu />
        </Variant>
    );
}

function ModalDemo() {
    return (
        <Variant label="default">
            <StaticModal />
        </Variant>
    );
}

function TabPanelDemo({ tabPanel }) {
    return (
        <Variant label="default" wide>
            <div className="w-full">{tabPanel}</div>
        </Variant>
    );
}

const demos = {
    "component-toggle": ToggleDemo,
    "component-slider": SliderDemo,
    "component-dropdown": DropdownDemo,
    "component-text": TextDemo,
    "component-color": ColorDemo,
    "component-list": ListDemo,
    "component-mini-switcher": MiniSwitcherDemo,
    "component-button": ButtonDemo,
    "component-bind": BindDemo,
    "component-info": InfoDemo,
    "component-divider": DividerDemo,
    "component-tooltip": TooltipDemo,
    "component-notification": NotificationDemo,
    "component-search": SearchDemo,
    "component-switcher": SwitcherDemo,
    "component-sidebar": SidebarDemo,
    "component-context-menu": ContextMenuDemo,
    "component-modal": ModalDemo,
    "component-tab-panel": TabPanelDemo,
};

export function ComponentPreview({ id, tabPanel }) {
    const Demo = demos[id];
    if (!Demo) return null;
    return (
        <div
            key={id}
            className="tab-layout-in flex h-full min-h-0 flex-col items-start gap-5 overflow-y-auto px-1 py-1 scrollbar-none [&::-webkit-scrollbar]:hidden"
        >
            <Demo tabPanel={tabPanel} />
        </div>
    );
}