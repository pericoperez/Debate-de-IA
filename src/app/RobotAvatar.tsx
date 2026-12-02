"use client";

// Avatar de cada IA con el Web Component <boop-face> (paquete boopface, versión "lite" sin skins).
// El paquete usa window/document al cargarse, así que se importa solo en el navegador.
// Si se indica `personality`, el robot cambia de aspecto y de expresiones (ver robotLooks.ts).
import { useEffect, useRef } from "react";
import type { BoopFace } from "boopface";
import type { PersonalityId } from "@/lib/personalities";
import { ROBOT_LOOKS } from "./robotLooks";

export type RobotWho = "openai" | "mistral" | "deepseek";
export type RobotMood = "idle" | "waiting" | "success" | "failure";

const COLOR: Record<RobotWho, string> = {
  openai: "#3f88c5",
  mistral: "#d00000",
  deepseek: "#136f63",
};

const NAME: Record<RobotWho, string> = { openai: "OpenAI", mistral: "Mistral", deepseek: "DeepSeek" };

/** Cada cuánto repite su expresión característica mientras está en reposo (si `loop`). */
const LOOP_MS = 6500;

let loader: Promise<unknown> | null = null;
const loadBoopFace = () => (loader ??= import("boopface/lite").then(() => customElements.whenDefined("boop-face")));

export default function RobotAvatar({
  who,
  personality,
  size = 44,
  mood = "idle",
  loop = false,
  className,
}: {
  who: RobotWho;
  personality?: PersonalityId;
  size?: number;
  mood?: RobotMood;
  /** Repetir de vez en cuando las expresiones de la personalidad (en reposo). */
  loop?: boolean;
  className?: string;
}) {
  const ref = useRef<BoopFace>(null);
  const look = personality ? ROBOT_LOOKS[personality] : undefined;

  useEffect(() => {
    let cancelled = false;
    let first: ReturnType<typeof setTimeout> | undefined;
    let repeat: ReturnType<typeof setInterval> | undefined;

    loadBoopFace().then(() => {
      const face = ref.current;
      if (cancelled || !face) return;
      face.setHeadRoundness(look?.roundness ?? 50);

      if (mood === "waiting") return void face.startWaiting();
      if (mood === "success") return void face.play("success");
      if (mood === "failure") return void face.play("failure");

      face.reset();
      if (!look) return;
      // Expresión característica al aparecer o al cambiar de personalidad y, si se pide,
      // la va repitiendo alternando sus expresiones.
      let i = 0;
      const playNext = () => void face.play(look.expressions[i++ % look.expressions.length]);
      first = setTimeout(playNext, 300);
      if (loop) repeat = setInterval(playNext, LOOP_MS);
    });

    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(repeat);
    };
  }, [mood, look, loop]);

  return (
    <span
      className={className}
      role="img"
      aria-label={`Avatar de ${NAME[who]}${personality ? ` (${personality})` : ""}`}
      style={{ width: size, height: size, flex: "none", display: "inline-block" }}
    >
      {/* key: al cambiar de personalidad se vuelve a crear, porque eye-style y antenna se leen al montarse. */}
      <boop-face
        key={personality ?? "neutral"}
        ref={ref}
        size={size}
        color={COLOR[who]}
        eye-color={look?.eyeColor ?? "#ffffff"}
        eye-style={look?.sharpEyes ? "sharp" : undefined}
        antenna={look && !look.antenna ? "false" : undefined}
        idle-gaze={look && !look.idleGaze ? "false" : undefined}
        auto-sleep="0"
        petting="false"
      />
    </span>
  );
}
