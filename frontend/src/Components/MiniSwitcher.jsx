export function MiniSwitcher({ options, value, onChange }) {
    return (
        <div className="flex w-fit max-w-full items-center gap-2 rounded-lg">
            {options.map((option) => (
                <button
                    key={option}
                    type="button"
                    data-solid
                    onClick={() => onChange?.(option)}
                    className={`h-5 shrink-0 cursor-pointer whitespace-nowrap rounded-md px-2 text-xs leading-none transition-colors duration-150 ease-out ${
                        option === value ? "bg-hover text-text-white" : "text-text-white/60 hover:bg-hover"
                    }`}
                >
                    {option}
                </button>
            ))}
        </div>
    );
}
