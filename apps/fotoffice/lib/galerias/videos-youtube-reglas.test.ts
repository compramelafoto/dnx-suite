import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { VideosYoutube } from "@/components/galeria-publica/videos-youtube";
import { MAX_TITULO_VIDEO_YOUTUBE, MENSAJES_VIDEO_YOUTUBE, leerDatosVideoYoutube, reproductorDeVideoYoutube } from "./videos-youtube-reglas";

describe("leerDatosVideoYoutube", () => {
  it("acepta las formas de compartir de YouTube y guarda sólo el id", () => {
    for (const enlace of ["https://youtu.be/d99BoJadUg8", "https://www.youtube.com/watch?v=d99BoJadUg8&t=3", "youtube.com/shorts/d99BoJadUg8", "https://www.youtube.com/embed/d99BoJadUg8"]) {
      expect(leerDatosVideoYoutube({ enlace })).toEqual({ ok: true, youtubeId: "d99BoJadUg8", titulo: null });
    }
  });

  it("limpia el título y lo deja nulo si viene vacío", () => {
    expect(leerDatosVideoYoutube({ enlace: "https://youtu.be/d99BoJadUg8", titulo: "  El   vals " })).toMatchObject({ titulo: "El vals" });
    expect(leerDatosVideoYoutube({ enlace: "https://youtu.be/d99BoJadUg8", titulo: "   " })).toMatchObject({ titulo: null });
  });

  it("rechaza lo que no es un video y los títulos largos", () => {
    expect(leerDatosVideoYoutube({ enlace: "https://vimeo.com/123" }).ok).toBe(false);
    expect(leerDatosVideoYoutube({ enlace: "" }).ok).toBe(false);
    expect(leerDatosVideoYoutube(null).ok).toBe(false);
    expect(leerDatosVideoYoutube({ enlace: "https://youtu.be/d99BoJadUg8", titulo: "x".repeat(MAX_TITULO_VIDEO_YOUTUBE + 1) })).toEqual({ ok: false, error: MENSAJES_VIDEO_YOUTUBE.titulo });
  });

  it("el reproductor usa youtube-nocookie", () => {
    expect(reproductorDeVideoYoutube("d99BoJadUg8")).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/d99BoJadUg8\?/);
  });
});

describe("sección «Videos» de la galería del cliente", () => {
  it("no muestra nada si no hay videos", () => {
    expect(renderToStaticMarkup(createElement(VideosYoutube, { videos: [], nombreGaleria: "XV Alma" }))).toBe("");
  });

  it("muestra el título, la miniatura y no carga el reproductor hasta que se toca", () => {
    const h = renderToStaticMarkup(
      createElement(VideosYoutube, { videos: [{ id: "v1", youtubeId: "d99BoJadUg8", titulo: null }, { id: "v2", youtubeId: "EbM6Rc1nTlk", titulo: "El vals" }], nombreGaleria: "XV Alma" }),
    );
    expect(h).toContain(">Videos</h2>");
    expect(h).toContain("XV Alma");
    expect(h).toContain("El vals");
    expect(h).toContain("i.ytimg.com/vi/EbM6Rc1nTlk/");
    expect(h).toContain("https://youtu.be/d99BoJadUg8");
    expect(h).not.toContain("<iframe");
  });
});
