import { Button, Modal } from "../ui";

export function ActionModal({
  notice,
  title = "Resultado de la operación",
  onClose,
}: {
  notice: string;
  title?: string;
  onClose: () => void;
}) {
  if (!notice) return null;
  return (
    <Modal title={title} onClose={onClose}>
      <p>{notice}</p>
      <Button className="mt-5" onClick={onClose}>
        Entendido
      </Button>
    </Modal>
  );
}

export function StatusTabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { key: T; label: string; count?: number }[];
  active: T;
  onChange: (key: T) => void;
}) {
  return (
    <div className="tabs" role="group" aria-label="Filtrar por estado">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          aria-pressed={active === tab.key}
          className={active === tab.key ? "active" : ""}
          aria-pressed={active === tab.key}
          onClick={() => onChange(tab.key)}
        >
          {tab.label}
          {tab.count !== undefined && (
            <span className="ml-1 subtle">{tab.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}
