"use client";

// Avatar de cada IA con el Web Component <boop-face> (paquete boopface, versión "lite" sin skins).
// El paquete usa window/document al cargarse, así que se importa solo en el navegador.
import { useEffect, useRef } from "react";
import type { BoopFace } from "boopface";

export type RobotWho = "openai" | "mistral" | "deepseek";
export type RobotMood = "idle" | "waiting" | "success" | "failure";

const COLOR: Record<RobotWho, string> = {
  openai: "#3f88c5",
  mistral: "#d00000",
  deepseek: "#136f63",
};

const NAME: Record<RobotWho, string> = { openai: "OpenAI", mistral: "Mistral", deepseek: "DeepSeek" };

let loader: Promise<unknown> | null = null;
const loadBoopFace = () => (loader ??= import("boopface/lite").then(() => customElements.whenDefined("boop-face")));

export default function RobotAvatar({
  who,
  size = 44,
  mood = "idle",
  className,
}: {
  who: RobotWho;
  size?: number;
  mood?: RobotMood;
  className?: string;
}) {
  const ref = useRef<BoopFace>(null);

  useEffect(() => {
    let cancelled = false;
    loadBoopFace().then(() => {
      const face = ref.current;
      if (cancelled || !face) return;
      if (mood === "waiting") void face.startWaiting();
      else if (mood === "success") void face.play("success");
      else if (mood === "failure") void face.play("failure");
      else face.reset();
    });
    return () => {
      cancelled = true;
    };
  }, [mood]);

  return (
    <span className={className} role="img" aria-label={`Avatar de ${NAME[who]}`} style={{ width: size, height: size, flex: "none" }}>
      <boop-face ref={ref} size={size} color={COLOR[who]} eye-color="#ffffff" auto-sleep="0" petting="false" />
    </span>
  );
}
