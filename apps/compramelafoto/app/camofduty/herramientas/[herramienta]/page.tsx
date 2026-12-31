import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import SimulatorShell from "@/components/simulator/SimulatorShell";
import ToolRenderer from "@/components/camofduty/tools/ToolRenderer";
import ToolIcon from "@/components/camofduty/tools/ToolIcon";
import { TOOLS, toolBySlug } from "@/lib/camofduty/tools/catalog";
import "@/styles/camofduty/herramientas.css";

export function generateStaticParams() {
  return TOOLS.map((t) => ({ herramienta: t.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ herramienta: string }> }): Promise<Metadata> {
  const tool = toolBySlug((await params).herramienta);
  return tool ? { title: `${tool.title} — Herramientas Cam Of Duty`, description: tool.summary } : {};
}

export default async function HerramientaPage({ params }: { params: Promise<{ herramienta: string }> }) {
  const tool = toolBySlug((await params).herramienta);
  if (!tool) notFound();
  const index = TOOLS.findIndex((t) => t.slug === tool.slug);
  const next = TOOLS[(index + 1) % TOOLS.length];

  return (
    <SimulatorShell variant="landing">
      <main className="cod-tools cod-tools--detail">
        <nav className="cod-course__crumbs" aria-label="Ubicación">
          <Link href="/camofduty/herramientas">Herramientas</Link> · <span>{tool.title}</span>
        </nav>
        <header className="cod-tools__head">
          <span className="cod-tool-card__icon">
            <ToolIcon icon={tool.icon} />
          </span>
          <div>
            <h1 className="cod-section-title">{tool.title}</h1>
            <p className="cod-tools__lead">{tool.summary}</p>
          </div>
        </header>

        <ToolRenderer slug={tool.slug} />

        <div className="cod-tools__learn">
          <section>
            <h2>Qué tenés que saber</h2>
            {tool.explanation.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </section>
          <section>
            <h2>Probá esto</h2>
            <ol>
              {tool.tryThis.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ol>
          </section>
        </div>

        <nav className="cod-tools__next" aria-label="Más herramientas">
          <Link href="/camofduty/herramientas" className="cod-btn cod-btn--ghost cod-btn--sm">
            ← Todas las herramientas
          </Link>
          <Link href={`/camofduty/herramientas/${next.slug}`} className="cod-btn cod-btn--secondary cod-btn--sm">
            Siguiente: {next.title} →
          </Link>
        </nav>
      </main>
    </SimulatorShell>
  );
}
