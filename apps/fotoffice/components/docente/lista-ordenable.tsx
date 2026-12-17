"use client";

import { useState, type ReactNode } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { reordenar } from "@/lib/registro-docente/ui";

type Props<T extends { id: string }> = {
  items: T[];
  /** false: sin manija y sin arrastre. */
  habilitada: boolean;
  /**
   * Se llama al soltar con el id y la nueva posición. Si devuelve (o resuelve) `false`, o si la promesa
   * se rechaza, se vuelve al orden que había antes de soltar.
   */
  onMover(id: string, posicion: number): void | boolean | Promise<boolean | void>;
  render(item: T, manija: ReactNode): ReactNode;
};

const ETIQUETA = "Arrastrar para reordenar";
const SEPARADOR = "\u0000";

/**
 * Lista que se reordena arrastrando desde una manija (o con el teclado). El orden se muestra enseguida
 * (optimista). Se vuelve atrás si `onMover` devuelve `false` o falla (ver su contrato), y se toma el
 * orden del padre cada vez que cambia la secuencia de ids de `items` (no su referencia).
 */
export function ListaOrdenable<T extends { id: string }>({ items, habilitada, onMover, render }: Props<T>) {
  const clave = items.map((i) => i.id).join(SEPARADOR);
  const [ids, setIds] = useState(() => items.map((i) => i.id));
  const [claveEntrante, setClaveEntrante] = useState(clave);
  if (claveEntrante !== clave) {
    setClaveEntrante(clave);
    setIds(items.map((i) => i.id));
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function alSoltar({ active, over }: DragEndEvent) {
    const id = String(active.id);
    const r = reordenar(ids, id, over ? String(over.id) : null);
    if (r === null) return;
    const anterior = ids;
    setIds(r.ids);
    try {
      if ((await onMover(id, r.posicion)) === false) setIds(anterior);
    } catch {
      setIds(anterior);
    }
  }

  const porId = new Map(items.map((i) => [i.id, i]));
  const ordenados = ids.flatMap((id) => {
    const item = porId.get(id);
    return item ? [item] : [];
  });

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={habilitada ? alSoltar : undefined}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy} disabled={!habilitada}>
        <ul className="space-y-2">
          {ordenados.map((item) => (
            <Fila key={item.id} id={item.id} habilitada={habilitada}>
              {(manija) => render(item, manija)}
            </Fila>
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function Fila({ id, habilitada, children }: { id: string; habilitada: boolean; children: (manija: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: !habilitada,
  });
  const manija = habilitada ? (
    <button
      type="button"
      ref={setActivatorNodeRef}
      aria-label={ETIQUETA}
      title={ETIQUETA}
      className="inline-flex size-10 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-[var(--doc-texto-2)] transition-colors duration-200 hover:bg-[var(--doc-barra)] active:cursor-grabbing motion-reduce:transition-none sm:size-[30px]"
      {...attributes}
      {...listeners}
    >
      <GripVertical aria-hidden className="size-4" />
    </button>
  ) : null;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={isDragging ? "relative z-10 opacity-80" : undefined}
    >
      {children(manija)}
    </li>
  );
}
