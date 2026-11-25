import { useRef, useState } from "react";
import { Modal } from "./components";
import { Icon } from "./icons";

/** A keyboard-accessible picker shared by the shell, preferences and map. */
export function Select<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  return (
    <>
      <button ref={trigger} type="button" className="select-trigger" aria-label={label}
        aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <span>{options.find((option) => option.value === value)?.label ?? label}</span>
        <Icon name="down" size={14} />
      </button>
      {open && <Modal title={label} onClose={close}>
        <div role="listbox" aria-label={label} className="select-options" onKeyDown={(event) => {
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'));
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          const next = event.key === "ArrowDown" ? (index + 1) % buttons.length
            : event.key === "ArrowUp" ? (index - 1 + buttons.length) % buttons.length
            : event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : -1;
          if (next >= 0) { event.preventDefault(); buttons[next]?.focus(); }
        }}>
          {options.map((option, index) => <button type="button" role="option" key={option.value}
            aria-selected={option.value === value} autoFocus={option.value === value || (!options.some((item) => item.value === value) && index === 0)}
            data-initial-focus={option.value === value || (!options.some((item) => item.value === value) && index === 0) || undefined}
            className="select-option" onClick={() => { onChange(option.value); close(); }}>
            {option.label}{option.value === value && <Icon name="check" size={16} />}
          </button>)}
        </div>
      </Modal>}
    </>
  );
}
