/// <reference types="next/image-types/global" />
import selfie from "@/components/imagenes/celular-invitado/selfie.webp";
import bailando from "@/components/imagenes/celular-invitado/bailando.webp";
import brindis from "@/components/imagenes/celular-invitado/brindis.webp";
import mesa from "@/components/imagenes/celular-invitado/mesa.webp";
import abrazo from "@/components/imagenes/celular-invitado/abrazo.webp";

/**
 * El celular de un invitado después de la selfie. La persona no existe: las fotos se generaron con
 * IA para no mostrar la cara de ningún cliente. Se importan (y no van en `public`) para que salgan
 * por `/_next/static`, que funciona igual en los dominios propios.
 */
const FOTOS = [bailando, brindis, mesa, abrazo];

export function CelularInvitado({ precioFoto }: { precioFoto: string }) {
  return (
    <div role="img" aria-label="Ejemplo del celular de un invitado: se sacó una selfie y ve las fotos en las que aparece" className="relative mx-auto w-[17rem]">
      {/* Botones del costado */}
      <span className="absolute -left-[3px] top-24 h-12 w-[3px] rounded-l bg-zinc-600" />
      <span className="absolute -left-[3px] top-40 h-12 w-[3px] rounded-l bg-zinc-600" />
      <span className="absolute -right-[3px] top-32 h-16 w-[3px] rounded-r bg-zinc-600" />

      <div className="rounded-[2.9rem] bg-gradient-to-br from-zinc-400 via-zinc-700 to-zinc-500 p-[3px] shadow-[0_30px_60px_-15px_rgba(0,0,0,0.7)]">
        <div className="rounded-[2.75rem] bg-black p-[7px]">
          <div className="relative overflow-hidden rounded-[2.35rem] bg-white text-slate-900">
            <div className="relative flex h-10 items-center justify-between px-6 pt-1 text-[11px] font-semibold">
              <span>23:47</span>
              <span className="absolute left-1/2 top-2 h-[22px] w-[74px] -translate-x-1/2 rounded-full bg-black" />
              <span className="flex items-center gap-1">
                <span className="flex items-end gap-[1.5px]">
                  {[4, 6, 8, 10].map((h) => <span key={h} style={{ height: h }} className="w-[2.5px] rounded-[1px] bg-slate-900" />)}
                </span>
                <span className="ml-0.5 h-[10px] w-[19px] rounded-[3px] border border-slate-500 p-[1px]">
                  <span className="block h-full w-3/4 rounded-[1.5px] bg-slate-900" />
                </span>
              </span>
            </div>

            <div className="flex items-center gap-3 px-4 pb-3 pt-2">
              <span className="relative shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={selfie.src} alt="" width={56} height={56} className="h-14 w-14 rounded-full object-cover ring-2 ring-emerald-500 ring-offset-2" />
                <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-[11px] font-bold text-white ring-2 ring-white">✓</span>
              </span>
              <span>
                <span className="block text-[15px] font-bold leading-tight">¡Te encontramos!</span>
                <span className="mt-0.5 block text-xs text-slate-500">Estas son tus fotos</span>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-[3px]">
              {FOTOS.map((f, i) => (
                <span key={f.src} className="relative block aspect-square">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f.src} alt="" width={128} height={128} className="h-full w-full object-cover" />
                  {i === 0 ? (
                    <>
                      <span className="absolute inset-0 ring-[3px] ring-inset ring-[var(--fo-accent)]" />
                      <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--fo-accent)] text-xs font-bold text-[var(--fo-on-accent,#fff)]">✓</span>
                    </>
                  ) : (
                    <span className="absolute right-2 top-2 h-6 w-6 rounded-full border-2 border-white bg-black/20" />
                  )}
                </span>
              ))}
            </div>

            <div className="px-4 pb-2 pt-3">
              <div className="flex items-baseline justify-between text-sm">
                <span className="text-slate-500">1 foto elegida</span>
                <span className="font-bold tabular-nums">{precioFoto}</span>
              </div>
              <div className="mt-2.5 rounded-xl bg-[var(--fo-accent)] py-2.5 text-center text-sm font-semibold text-[var(--fo-on-accent,#fff)]">Comprar</div>
              <span className="mx-auto mt-3 block h-1 w-24 rounded-full bg-slate-900" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
