"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Aviso, Boton } from "@/app/_ui";
import { leerCodigoDni, nombreLegal, type DatosDni } from "@/lib/identidad/propio/codigo-dni";
import type { Gesto } from "@/lib/identidad/propio/decision";
import {
  cumple,
  deFrente,
  INSTRUCCION,
  ladoDelGiro,
  ordenAlAzar,
  posicionNariz,
  type Lectura,
} from "@/lib/identidad/propio/gestos";

/*
 * Las librerías de visión se cargan desde un CDN al abrir la pantalla (versiones fijas), para no
 * sumar dependencias al proyecto. Todo corre en el celular; al servidor sólo van las fotos.
 */
const MEDIAPIPE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODELO_CARA =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const ZXING = "https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/+esm";

/* eslint-disable @typescript-eslint/no-explicit-any */
const cargar = (url: string): Promise<any> => import(/* webpackIgnore: true */ url);

type Foto = { blob: Blob; url: string };

function aJpeg(fuente: CanvasImageSource, ancho: number, alto: number, max: number): Promise<Foto> {
  const escala = Math.min(1, max / Math.max(ancho, alto));
  const c = document.createElement("canvas");
  c.width = Math.round(ancho * escala);
  c.height = Math.round(alto * escala);
  c.getContext("2d")!.drawImage(fuente, 0, 0, c.width, c.height);
  return new Promise((ok, mal) =>
    c.toBlob((b) => (b ? ok({ blob: b, url: URL.createObjectURL(b) }) : mal(new Error("foto"))), "image/jpeg", 0.88),
  );
}

async function leerCodigo(imagen: ImageBitmap): Promise<string | null> {
  const BD = (window as any).BarcodeDetector;
  if (BD) {
    try {
      const formatos: string[] = (await BD.getSupportedFormats?.()) ?? [];
      if (formatos.includes("pdf417")) {
        const r = await new BD({ formats: ["pdf417"] }).detect(imagen);
        if (r[0]?.rawValue) return r[0].rawValue as string;
      }
    } catch {
      /* se prueba con ZXing */
    }
  }
  try {
    const z = await cargar(ZXING);
    const c = document.createElement("canvas");
    c.width = imagen.width;
    c.height = imagen.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(imagen, 0, 0);
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    const gris = new Uint8ClampedArray(c.width * c.height);
    for (let i = 0; i < gris.length; i++) gris[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
    const fuente = new z.RGBLuminanceSource(gris, c.width, c.height);
    const mapa = new z.BinaryBitmap(new z.HybridBinarizer(fuente));
    const pistas = new Map([[z.DecodeHintType.TRY_HARDER, true]]);
    return new z.PDF417Reader().decode(mapa, pistas).getText();
  } catch {
    return null;
  }
}

type Paso = "dni" | "vida" | "enviando" | "fin";
type Resultado = { estado: string; motivo: string | null } | null;

export function CapturaIdentidad() {
  const [paso, setPaso] = useState<Paso>("dni");
  const [fotoDni, setFotoDni] = useState<Foto | null>(null);
  const [codigo, setCodigo] = useState<string | null>(null);
  const [datos, setDatos] = useState<DatosDni | null>(null);
  const [numero, setNumero] = useState("");
  const [leyendo, setLeyendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resultado>(null);

  async function elegirDni(e: React.ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0];
    if (!archivo) return;
    setError(null);
    setLeyendo(true);
    try {
      const bmp = await createImageBitmap(archivo);
      setFotoDni(await aJpeg(bmp, bmp.width, bmp.height, 1600));
      const crudo = await leerCodigo(bmp);
      setCodigo(crudo);
      setDatos(leerCodigoDni(crudo));
    } catch {
      setError("No pudimos abrir la foto. Probá con otra.");
    } finally {
      setLeyendo(false);
    }
  }

  const numeroOk = datos !== null || /^\d{7,8}$/.test(numero.replace(/\D/g, ""));

  async function enviar(fotos: Record<"frente" | Gesto, Foto>) {
    setPaso("enviando");
    const form = new FormData();
    form.set("dni", fotoDni!.blob, "dni.jpg");
    if (codigo) form.set("codigo", codigo);
    if (!datos) form.set("numero", numero.replace(/\D/g, ""));
    for (const [k, f] of Object.entries(fotos)) form.set(k, f.blob, `${k}.jpg`);
    try {
      const res = await fetch("/api/identidad/propio", { method: "POST", body: form });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "No pudimos completar la verificación. Volvé a intentarlo.");
        setPaso("vida");
        return;
      }
      setResultado(json);
      setPaso("fin");
    } catch {
      setError("Se cortó la conexión. Volvé a intentarlo.");
      setPaso("vida");
    }
  }

  if (paso === "fin" && resultado) return <Final resultado={resultado} />;

  return (
    <div className="pila">
      {error && <Aviso tipo="error">{error}</Aviso>}

      {paso === "dni" && (
        <section className="superficie pila" aria-labelledby="paso-dni">
          <h2 id="paso-dni">1. Foto del frente de tu DNI</h2>
          <p className="texto-secundario">
            Apoyá el DNI sobre una mesa, con buena luz y sin reflejos. Que se vean las cuatro esquinas y
            el código de barras.
          </p>
          <label className="boton boton-secundario">
            {fotoDni ? "Sacar otra foto" : "Sacar la foto del DNI"}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={elegirDni}
              className="solo-lectores"
            />
          </label>
          {leyendo && <p className="texto-secundario">Leyendo el código de barras…</p>}
          {fotoDni && !leyendo && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fotoDni.url} alt="Foto de tu DNI" style={{ maxWidth: "100%", borderRadius: 8 }} />
              {datos ? (
                <Aviso tipo="exito">
                  Leímos tu DNI: {nombreLegal(datos)}, número terminado en {datos.dni.slice(-3)}.
                </Aviso>
              ) : (
                <div className="campo">
                  <label className="campo-etiqueta" htmlFor="numero-dni">
                    No pudimos leer el código de barras. Escribí tu número de DNI
                  </label>
                  <input
                    id="numero-dni"
                    className="control"
                    inputMode="numeric"
                    value={numero}
                    onChange={(e) => setNumero(e.target.value)}
                    placeholder="30123456"
                  />
                  <span className="campo-ayuda">
                    También podés sacar otra foto más cerca. Si seguís sin código, una persona revisa tu
                    verificación.
                  </span>
                </div>
              )}
              <div className="acciones">
                <Boton type="button" disabled={!numeroOk} onClick={() => setPaso("vida")}>
                  Seguir con la prueba de vida
                </Boton>
              </div>
            </>
          )}
        </section>
      )}

      {(paso === "vida" || paso === "enviando") && (
        <PruebaDeVida enviando={paso === "enviando"} onListo={enviar} onError={setError} />
      )}
    </div>
  );
}

function Final({ resultado }: { resultado: NonNullable<Resultado> }) {
  if (resultado.estado === "APPROVED") {
    return (
      <section className="superficie pila">
        <Aviso tipo="exito">Listo: tu identidad quedó verificada.</Aviso>
        <a className="boton boton-principal" href="/cuenta/verificacion">
          Ir a Mi verificación
        </a>
      </section>
    );
  }
  if (resultado.estado === "IN_REVIEW") {
    return (
      <section className="superficie pila">
        <Aviso tipo="revision">
          Recibimos tus fotos. Una persona las revisa y te avisamos por correo, en general en menos de un
          día hábil.
        </Aviso>
        <a className="boton boton-secundario" href="/cuenta/verificacion">
          Volver a Mi verificación
        </a>
      </section>
    );
  }
  return (
    <section className="superficie pila">
      <Aviso tipo="error">
        No pudimos confirmar que seas la persona del DNI. Probá de nuevo con buena luz, sin anteojos y con
        el DNI bien enfocado.
      </Aviso>
      <a className="boton boton-principal" href="/verificacion">
        Volver a intentar
      </a>
    </section>
  );
}

type Etapa = "frente" | Gesto;

function PruebaDeVida({
  enviando,
  onListo,
  onError,
}: {
  enviando: boolean;
  onListo: (fotos: Record<Etapa, Foto>) => void;
  onError: (m: string | null) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [estado, setEstado] = useState<"inicio" | "cargando" | "activo" | "listo">("inicio");
  const [instruccion, setInstruccion] = useState("");
  const [avance, setAvance] = useState(0);
  const detener = useRef<() => void>(() => {});

  useEffect(() => () => detener.current(), []);

  const empezar = useCallback(async () => {
    onError(null);
    setEstado("cargando");
    let stream: MediaStream | null = null;
    let corriendo = true;
    detener.current = () => {
      corriendo = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      });
      const v = video.current!;
      v.srcObject = stream;
      await v.play();
      const vision = await cargar(`${MEDIAPIPE}/vision_bundle.mjs`);
      const archivos = await vision.FilesetResolver.forVisionTasks(`${MEDIAPIPE}/wasm`);
      const detector = await vision.FaceLandmarker.createFromOptions(archivos, {
        baseOptions: { modelAssetPath: MODELO_CARA, delegate: "GPU" },
        outputFaceBlendshapes: true,
        runningMode: "VIDEO",
        numFaces: 2,
      });

      const etapas: Etapa[] = ["frente", ...ordenAlAzar()];
      const fotos: Partial<Record<Etapa, Foto>> = {};
      let i = 0;
      let ladoAnterior: -1 | 1 | null = null;
      let desde = 0;
      let inicioEtapa = performance.now();
      setEstado("activo");
      setInstruccion(INSTRUCCION[etapas[0]]);

      const ciclo = async () => {
        if (!corriendo) return;
        const ahora = performance.now();
        const r = detector.detectForVideo(v, ahora);
        const caras = r.faceLandmarks?.length ?? 0;
        const formas = r.faceBlendshapes?.[0]?.categories ?? [];
        const valor = (n: string) => formas.find((c: any) => c.categoryName === n)?.score ?? 0;
        const l: Lectura = {
          caras,
          nariz: caras ? posicionNariz(r.faceLandmarks[0]) : null,
          parpadeo: Math.min(valor("eyeBlinkLeft"), valor("eyeBlinkRight")),
        };
        const etapa = etapas[i];
        const ok = etapa === "frente" ? deFrente(l) : cumple(etapa, l, ladoAnterior);
        // De frente se pide quieto un instante; los gestos se toman en cuanto se ven.
        if (ok && !desde) desde = ahora;
        if (!ok) desde = 0;
        if (ok && ahora - desde >= (etapa === "frente" ? 600 : 120)) {
          fotos[etapa] = await aJpeg(v, v.videoWidth, v.videoHeight, 720);
          if (etapa === "izquierda" || etapa === "derecha") ladoAnterior = ladoDelGiro(l) as -1 | 1;
          i += 1;
          desde = 0;
          inicioEtapa = ahora;
          setAvance(i);
          if (i === etapas.length) {
            detener.current();
            detector.close?.();
            setEstado("listo");
            onListo(fotos as Record<Etapa, Foto>);
            return;
          }
          setInstruccion(INSTRUCCION[etapas[i]]);
        } else if (ahora - inicioEtapa > 20_000) {
          detener.current();
          setEstado("inicio");
          onError("No detectamos el gesto. Buscá buena luz, que se vea toda tu cara, y probá de nuevo.");
          return;
        } else if (caras > 1) {
          setInstruccion("Tiene que haber una sola persona frente a la cámara");
        } else if (caras === 0) {
          setInstruccion("No vemos tu cara: acercate y mirá a la cámara");
        } else {
          setInstruccion(INSTRUCCION[etapa]);
        }
        requestAnimationFrame(ciclo);
      };
      requestAnimationFrame(ciclo);
    } catch (e) {
      detener.current();
      setEstado("inicio");
      onError(
        e instanceof DOMException && e.name === "NotAllowedError"
          ? "Necesitamos permiso para usar la cámara. Habilitalo en el navegador y probá de nuevo."
          : "No pudimos abrir la cámara o la prueba de vida. Probá desde el celular, con Chrome o Safari actualizados.",
      );
    }
  }, [onError, onListo]);

  return (
    <section className="superficie pila" aria-labelledby="paso-vida">
      <h2 id="paso-vida">2. Prueba de vida</h2>
      <p className="texto-secundario">
        Vamos a pedirte que mires de frente y hagas tres gestos. Las fotos se usan sólo para comprobar que
        sos la persona del DNI.
      </p>
      <div style={{ position: "relative", maxWidth: 420, width: "100%", margin: "0 auto" }}>
        <video
          ref={video}
          playsInline
          muted
          style={{
            width: "100%",
            borderRadius: 12,
            transform: "scaleX(-1)",
            background: "#1d2420",
            display: estado === "activo" || estado === "cargando" ? "block" : "none",
          }}
        />
      </div>
      {estado === "activo" && (
        <p aria-live="polite" style={{ fontSize: "1.25rem", fontWeight: 600, textAlign: "center" }}>
          {instruccion} <span className="texto-secundario">({avance} de 4)</span>
        </p>
      )}
      {estado === "cargando" && <p className="texto-secundario">Abriendo la cámara…</p>}
      {enviando && <p className="texto-secundario">Comprobando tus fotos, puede tardar unos segundos…</p>}
      {estado === "inicio" && (
        <div className="acciones">
          <Boton type="button" onClick={empezar}>
            Abrir la cámara
          </Boton>
        </div>
      )}
    </section>
  );
}
