// Aspecto y expresiones del robot (BoopFace) según la personalidad. Solo interfaz: no se envía al modelo.
// El color de la cabeza sigue siendo el de cada IA (azul OpenAI, rojo Mistral) para saber siempre quién es quién.
import type { BoopFaceAction } from "boopface";
import type { PersonalityId } from "@/lib/personalities";

export interface RobotLook {
  /** Color de los ojos. */
  eyeColor: string;
  /** Forma de la cabeza: 0 = cuadrada, 50 = normal, 100 = muy redonda. */
  roundness: number;
  /** Ojos con corte recto (más severos) en lugar de redondeados. */
  sharpEyes: boolean;
  antenna: boolean;
  /** Si mira alrededor cuando está en reposo. */
  idleGaze: boolean;
  /** Expresiones características, que se van alternando. */
  expressions: BoopFaceAction[];
}

export const ROBOT_LOOKS: Record<PersonalityId, RobotLook> = {
  // Optimista: redonda, ojos amarillos, sonríe y da saltitos.
  optimista: {
    eyeColor: "#ffba08",
    roundness: 100,
    sharpEyes: false,
    antenna: true,
    idleGaze: true,
    expressions: ["success", "bounce"],
  },
  // Escéptica: cuadrada, ojos de corte recto, sin antena, mirada fija; entorna los ojos y desconfía.
  esceptica: {
    eyeColor: "#ffffff",
    roundness: 0,
    sharpEyes: true,
    antenna: false,
    idleGaze: false,
    expressions: ["inspect", "wary"],
  },
  // Pragmática: forma equilibrada, sin antena; asiente y observa.
  pragmatica: {
    eyeColor: "#ffffff",
    roundness: 35,
    sharpEyes: false,
    antenna: false,
    idleGaze: false,
    expressions: ["affirm", "observe"],
  },
  // Filósofa ética: redondeada, ojos azul claro; sopesa y piensa.
  etica: {
    eyeColor: "#cfe6f5",
    roundness: 80,
    sharpEyes: false,
    antenna: true,
    idleGaze: true,
    expressions: ["ponder", "think"],
  },
  // Abogada del diablo: ojos oscuros de corte recto; sonrisa pícara y guiño.
  provocadora: {
    eyeColor: "#032b43",
    roundness: 60,
    sharpEyes: true,
    antenna: true,
    idleGaze: true,
    expressions: ["smug", "wink"],
  },
};
