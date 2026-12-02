import type { Metadata } from "next";
import Link from "next/link";
import SimulatorShell from "@/components/simulator/SimulatorShell";
import ToolIcon from "@/components/camofduty/tools/ToolIcon";
import { TOOLS } from "@/lib/camofduty/tools/catalog";
import "@/styles/camofduty/herramientas.css";

export const metadata: Metadata = {
  title: "Herramientas para aprender fotografía — Cam Of Duty",
  description:
    "Calculadoras visuales de fotografía: profundidad de campo, triángulo de exposición, ángulo de visión, movimiento, luz y distancia, temperatura de color y composición.",
};

export default function HerramientasPage() {
  return (
    <SimulatorShell variant="landing">
      <main className="cod-tools">
        <section className="cod-tools__hero">
          <p className="cod-section-label">Herramientas</p>
          <h1 className="cod-section-title">Entendé la fotografía moviendo un control</h1>
          <p className="cod-tools__lead">
            Calculadoras visuales para ver, sin cámara y en segundos, qué cambia en la foto cuando tocás el diafragma, el tiempo de exposición, el ISO, la focal o la luz. Cada una trae una explicación corta y pruebas para hacer.
          </p>
        </section>
        <ul className="cod-tools__grid">
          {TOOLS.map((tool) => (
            <li key={tool.slug}>
              <Link href={`/camofduty/herramientas/${tool.slug}`} className="cod-tool-card">
                <span className="cod-tool-card__icon">
                  <ToolIcon icon={tool.icon} />
                </span>
                <span className="cod-tool-card__title">{tool.title}</span>
                <span className="cod-tool-card__text">{tool.summary}</span>
                <span className="cod-tool-card__go">Abrir →</span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </SimulatorShell>
  );
}
