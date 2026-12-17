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
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { posicionDestino } from "@/lib/registro-docente/ui";

type Props<T extends { id: string }> = {
  items: T[];
  /** false: sin manija y sin arrastre. */
  habilitada: boolean;
  onMover(id: string, posicion: number): void;
  render(item: T, manija: ReactNode): ReactNode;
};

const ETIQUETA = "Arrastrar para reordenar";

/**
 * Lista que se reordena arrastrando desde una manija (o con el teclado). El orden se muestra enseguida
 * (optimista); cuando el padre vuelve a mandar `items` —por ejemplo para deshacer un error—, se
 * reemplaza por el que llega.
 */
export function ListaOrdenable<T extends { id: string }>({ items, habilitada, onMover, render }: Props<T>) {
  const [orden, setOrden] = useState(items);
  const [previos, setPrevios] = useState(items);
  if (previos !== items) {
    setPrevios(items);
    setOrden(items);
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function alSoltar({ active, over }: DragEndEvent) {
    const id = String(active.id);
    const p = posicionDestino(
      orden.map((i) => i.id),
      id,
      over ? String(over.id) : null,
    );
    if (p === null) return;
    const desde = orden.findIndex((i) => i.id === id);
    setOrden(arrayMove(orden, desde, p));
    onMover(id, p);
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={habilitada ? alSoltar : undefined}>
      <SortableContext items={orden.map((i) => i.id)} strategy={verticalListSortingStrategy} disabled={!habilitada}>
        <ul className="space-y-2">
          {orden.map((item) => (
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
