"use client";

// Avatar de cada IA con el Web Component <boop-face> (paquete boopface, build completa con skins y 3D).
// El paquete usa window/document al cargarse, así que se importa solo en el navegador.
//
// Identidad por modelo (estilo común: la serie de skins «Gemas», vista 3D y el mismo tamaño):
//   OpenAI   → zafiro (azul), cabeza redondeada, ojos redondos, con antena.
//   Mistral  → rubí (rojo), cabeza casi cuadrada, ojos de corte recto, con antena.
//   DeepSeek → jade (verde), cabeza muy redonda, sin antena: la moderadora.
//
// Expresión: el componente hace `avatar.play(expression)` cada vez que cambia `playKey`
// (al mostrar un turno, también al volver a él con Anterior/Siguiente).
import { useEffect, useRef } from "react";
import type { BoopFace, BoopFaceSkin } from "boopface";
import { EXPRESSION_LABEL, type Expression } from "@/lib/expressions";

export type RobotWho = "openai" | "mistral" | "deepseek";

interface Identity {
  name: string;
  skin: BoopFaceSkin;
  /** Color de respaldo mientras se descarga la skin. */
  color: string;
  /** 0 = cuadrada, 100 = muy redonda. */
  roundness: number;
  sharpEyes: boolean;
  antenna: boolean;
}

export const IDENTITY: Record<RobotWho, Identity> = {
  openai: { name: "OpenAI", skin: "1006", color: "#2a6fd6", roundness: 55, sharpEyes: false, antenna: true },
  mistral: { name: "Mistral", skin: "1005", color: "#d0243f", roundness: 12, sharpEyes: true, antenna: true },
  deepseek: { name: "DeepSeek", skin: "1003", color: "#2f6d5b", roundness: 95, sharpEyes: false, antenna: false },
};

// La build completa se sirve como archivos estáticos (scripts/copiar-boopface.mjs): sus skins se cargan con
// `import(new URL(..., import.meta.url))`, que Turbopack no empaqueta. webpackIgnore: el navegador la importa tal cual.
const BOOPFACE_URL = "/vendor/boopface/boopface.js";
let loader: Promise<unknown> | null = null;
const loadBoopFace = () =>
  (loader ??= import(/* webpackIgnore: true */ BOOPFACE_URL).then(() => customElements.whenDefined("boop-face")));

/** Reproduce una expresión desde el reposo. «wake» necesita estar dormido antes para verse. */
function playExpression(face: BoopFace, expression: Expression): () => void {
  face.reset();
  if (expression === "idle") return () => {};
  if (expression === "wake") {
    void face.play("sleep");
    const t = setTimeout(() => void face.play("wake"), 900);
    return () => clearTimeout(t);
  }
  void face.play(expression);
  return () => {};
}

export default function RobotAvatar({
  who,
  size = 44,
  expression = "idle",
  playKey,
  reducedMotion = false,
  className,
}: {
  who: RobotWho;
  size?: number;
  /** Expresión que se reproduce (una de las 28 del catálogo). */
  expression?: Expression;
  /** Cambia para volver a reproducir la expresión (p. ej. el número de turno). */
  playKey?: string | number;
  reducedMotion?: boolean;
  className?: string;
}) {
  const ref = useRef<BoopFace>(null);
  const id = IDENTITY[who];

  useEffect(() => {
    let cancelled = false;
    let cleanup = () => {};
    loadBoopFace().then(() => {
      const face = ref.current;
      if (cancelled || !face) return;
      // «view» se pone con el método: React 19 asignaría el atributo como propiedad y en BoopFace solo tiene getter.
      if (face.view !== "3d") face.setView("3d");
      face.setHeadRoundness(id.roundness);
      cleanup = playExpression(face, expression);
    });
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [expression, playKey, id.roundness]);

  return (
    <span
      className={className}
      role="img"
      aria-label={`Avatar de ${id.name}${expression !== "idle" ? `: ${EXPRESSION_LABEL[expression].toLowerCase()}` : ""}`}
      style={{ width: size, height: size, flex: "none", display: "inline-block" }}
    >
      <boop-face
        ref={ref}
        size={size}
        skin={id.skin}
        color={id.color}
        eye-style={id.sharpEyes ? "sharp" : undefined}
        antenna={id.antenna ? undefined : "false"}
        motion={reducedMotion ? "reduce" : "auto"}
        idle-gaze="true"
        auto-sleep="0"
        wake-on="manual"
        petting="false"
      />
    </span>
  );
}
