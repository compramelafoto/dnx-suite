import {
  ArrowDownToLine,
  Bot,
  Calculator,
  ClipboardList,
  FileText,
  Hash,
  Images,
  Inbox,
  LayoutGrid,
  ListPlus,
  MessageCircle,
  MessageSquareText,
  Plug,
  Printer,
  Send,
  Settings,
  Tags,
  Truck,
  UserPlus,
  Users,
  Wallet2,
  Workflow,
} from "lucide-react";
import type { ComponentType } from "react";
import { hasLevel, type ModuleLevels } from "@/lib/permissions/levels";
import { SERVICE_LEADS_MODULE_KEY } from "@/lib/service-leads/constants";

// Claves de módulo como texto, igual que en `shell-nav.tsx`: los `acceso` de cada módulo
// arrastran la política de acceso al navegador.
const QUOTES_MODULE_KEY = "quotes";
const ORDERS_MODULE_KEY = "orders";
const CONTRACTS_MODULE_KEY = "contracts";
const GALLERY_MODULE_KEY = "gallery";
const PRINT_ORDERS_MODULE_KEY = "print-orders";

export type ItemInstitucion = {
  href: string;
  label: string;
  /** Qué se hace ahí, en una línea. */
  description: string;
  icon: ComponentType<{ className?: string }>;
  /** Cuándo el menú la marca como actual: sólo esa ruta, o también lo que cuelga de ella. */
  activeMatch: "exact" | "under";
};

/**
 * Las pantallas de la sección Institución: la configuración del negocio.
 *
 * Una sola lista para el menú lateral y para `/registro-docente/configuracion`, que en un
 * espacio solo docente reemplaza a esa sección. Así las dos ofrecen lo mismo, con las mismas
 * condiciones: dueño o admin (`canManageWorkspaceSettings`, Configuración no se delega) y,
 * para algunos ajustes, el módulo encendido.
 */
export function itemsInstitucion({
  puedeConfigurar,
  levels,
}: {
  /** `canManageWorkspaceSettings` del rol en el espacio activo. */
  puedeConfigurar: boolean;
  /** Nivel en cada módulo, de `getModuleLevels`. Un módulo apagado viene en NONE. */
  levels: ModuleLevels;
}): ItemInstitucion[] {
  if (!puedeConfigurar) return [];
  const ve = (moduleKey: string) => hasLevel(levels[moduleKey] ?? "NONE", "VIEW");
  return [
    {
      href: "/workspace/configuracion",
      label: "Datos de la institución",
      description: "Nombre, logo, domicilio y datos de contacto de la institución.",
      icon: Settings,
      activeMatch: "exact",
    },
    {
      href: "/workspace/configuracion/comision",
      label: "Comisión directiva",
      description: "Quién integra la comisión, con qué cargo y qué puede hacer cada uno.",
      icon: Users,
      activeMatch: "under",
    },
    {
      href: "/workspace/configuracion/equipo",
      label: "Equipo",
      description: "Quiénes trabajan en este espacio: invitar por correo y dar de baja.",
      icon: UserPlus,
      activeMatch: "under",
    },
    {
      href: "/workspace/configuracion/integraciones",
      label: "Integraciones",
      description: "Conexiones con Google, WhatsApp y otros servicios.",
      icon: Plug,
      activeMatch: "under",
    },
    {
      href: "/workspace/configuracion/whatsapp",
      label: "WhatsApp",
      description: "Conexión con Meta, respuestas automáticas del bot y simulador de mensajes.",
      icon: MessageCircle,
      activeMatch: "under",
    },
    {
      href: "/workspace/configuracion/telegram",
      label: "Telegram",
      description: "Avisos y aprobaciones por Telegram.",
      icon: Send,
      activeMatch: "under",
    },
    {
      href: "/workspace/configuracion/claude",
      label: "Claude",
      description: "Quiénes del equipo pueden usar FOTOFFICE desde Claude y qué cambió cada uno.",
      icon: Bot,
      activeMatch: "under",
    },
    {
      href: "/workspace/configuracion/cobros",
      label: "Cobros",
      description: "Cómo cobra la institución y en qué cuenta entra el dinero.",
      icon: Wallet2,
      activeMatch: "under",
    },
    // Etapas 0.1–0.6: configuración de dueño o admin, igual que el resto de Institución.
    {
      href: "/workspace/configuracion/modulos",
      label: "Módulos",
      description: "Encendé o apagá lo que usa tu organización.",
      icon: LayoutGrid,
      activeMatch: "under",
    },
    {
      href: "/workspace/configuracion/ficha",
      label: "Ficha",
      description: "Categorías de las notas y etiquetas de las fichas.",
      icon: Tags,
      activeMatch: "under",
    },
    {
      href: "/workspace/configuracion/circuitos",
      label: "Circuitos",
      description: "Etapas de ventas y trabajos, tareas automáticas y motivos de pérdida.",
      icon: Workflow,
      activeMatch: "under",
    },
    {
      href: "/workspace/configuracion/campos",
      label: "Campos",
      description: "Datos propios para las fichas.",
      icon: ListPlus,
      activeMatch: "under",
    },
    // Etapa 1: categorías, orígenes, roles y avisos de Consultas, sólo con el módulo encendido.
    ...(ve(SERVICE_LEADS_MODULE_KEY)
      ? [
          {
            href: "/workspace/configuracion/consultas",
            label: "Consultas",
            description: "Categorías, orígenes, roles de participante y avisos de consultas nuevas.",
            icon: Inbox,
            activeMatch: "under" as const,
          },
        ]
      : []),
    // Etapa 2: ajustes de Presupuestos. Con Consultas o Presupuestos encendido: los ajustes se
    // pueden dejar listos antes de encender el módulo `quotes`.
    ...(ve(SERVICE_LEADS_MODULE_KEY) || ve(QUOTES_MODULE_KEY)
      ? [
          {
            href: "/workspace/configuracion/presupuestos",
            label: "Cotizaciones",
            description: "Validez, condiciones generales, propuesta de pago y seguimiento de las cotizaciones.",
            icon: Calculator,
            activeMatch: "under" as const,
          },
        ]
      : []),
    // Etapa 3, Entrega B1: ajustes de Pedidos. Con Presupuestos o Pedidos encendido: se pueden
    // dejar listos antes de encender el módulo `orders`.
    ...(ve(QUOTES_MODULE_KEY) || ve(ORDERS_MODULE_KEY)
      ? [
          {
            href: "/workspace/configuracion/pedidos",
            label: "Pedidos",
            description: "Recordatorio de cuotas, rubro de ingreso por omisión y checklist de los pedidos.",
            icon: ClipboardList,
            activeMatch: "under" as const,
          },
        ]
      : []),
    // Etapa 5: ajustes y plantillas de Contratos, sólo con el módulo encendido.
    ...(ve(CONTRACTS_MODULE_KEY)
      ? [
          {
            href: "/workspace/configuracion/contratos",
            label: "Contratos",
            description: "Plantillas de contrato, datos de la empresa y recordatorios de firma.",
            icon: FileText,
            activeMatch: "under" as const,
          },
        ]
      : []),
    // Etapa 7: valores por omisión de las galerías, sólo con el módulo encendido.
    ...(ve(GALLERY_MODULE_KEY)
      ? [
          {
            href: "/workspace/configuracion/galeria",
            label: "Galería",
            description: "Mensaje de bienvenida, comentarios y descarga con los que nace cada galería.",
            icon: Images,
            activeMatch: "under" as const,
          },
        ]
      : []),
    {
      href: "/workspace/configuracion/plantillas",
      label: "Plantillas",
      description: "Textos de correo y WhatsApp para mandar desde las fichas, y la respuesta automática.",
      icon: MessageSquareText,
      activeMatch: "under",
    },
    {
      href: "/workspace/configuracion/numeracion",
      label: "Numeración",
      description: "Prefijo, año y próximo número de consultas, cotizaciones, pedidos y proyectos.",
      icon: Hash,
      activeMatch: "under",
    },
    {
      href: "/workspace/configuracion/proveedores",
      label: "Proveedores",
      description: "Los laboratorios y talleres a los que se mandan trabajos (La Isla, Román, Fotolag…).",
      icon: Truck,
      activeMatch: "under",
    },
    // Pedidos de impresión: tamaños y precios, sólo con el módulo encendido.
    ...(ve(PRINT_ORDERS_MODULE_KEY)
      ? [
          {
            href: "/workspace/configuracion/impresiones",
            label: "Impresiones",
            description: "Tamaños, costos y precios de las copias que piden los clientes desde su carpeta.",
            icon: Printer,
            activeMatch: "under" as const,
          },
        ]
      : []),
    // Etapa 8A: traer el CRM de Alboom. Dueño o admin, sin módulo propio.
    {
      href: "/workspace/configuracion/alboom",
      label: "Migración desde Alboom",
      description: "Conectar la cuenta de Alboom y copiar todo su CRM para migrarlo.",
      icon: ArrowDownToLine,
      activeMatch: "under",
    },
  ];
}
