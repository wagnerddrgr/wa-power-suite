interface ToggleRowProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

export function ToggleRow({ label, description, checked, onChange }: ToggleRowProps) {
  return (
    <label className="flex items-start justify-between gap-3 py-2 px-2.5 rounded-lg hover:bg-slate-100/80 dark:hover:bg-[#2a3942] cursor-pointer transition-colors">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-slate-800 dark:text-[#e9edef] leading-snug">{label}</div>
        {description && (
          <div className="text-[11px] text-slate-500 dark:text-[#8696a0] leading-snug mt-0.5">{description}</div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={(e) => {
          e.preventDefault();
          onChange(!checked);
        }}
        className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-wa-green' : 'bg-slate-300 dark:bg-[#3b4a54]'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
          }`}
        />
      </button>
    </label>
  );
}
