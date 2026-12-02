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
  // Analítica: cabeza algo cuadrada, ojos de corte recto, mirada fija; examina y observa con detalle.
  analitica: {
    eyeColor: "#ffffff",
    roundness: 25,
    sharpEyes: true,
    antenna: true,
    idleGaze: false,
    expressions: ["inspect", "observe"],
  },
  // Escéptica: cuadrada, ojos de corte recto, sin antena; recela y niega con la cabeza.
  esceptica: {
    eyeColor: "#ffffff",
    roundness: 0,
    sharpEyes: true,
    antenna: false,
    idleGaze: false,
    expressions: ["wary", "shake"],
  },
  // Pragmática: forma equilibrada, sin antena; asiente y observa.
  pragmatica: {
    eyeColor: "#ffffff",
    roundness: 40,
    sharpEyes: false,
    antenna: false,
    idleGaze: false,
    expressions: ["affirm", "observe"],
  },
  // Creativa: muy redonda, ojos amarillos; ojos de tragaperras (ideas) y saltitos.
  creativa: {
    eyeColor: "#ffba08",
    roundness: 100,
    sharpEyes: false,
    antenna: true,
    idleGaze: true,
    expressions: ["random", "bounce"],
  },
  // Empática: redondeada, ojos rosados; corazón y asentimiento.
  empatica: {
    eyeColor: "#ffd9e1",
    roundness: 85,
    sharpEyes: false,
    antenna: true,
    idleGaze: true,
    expressions: ["love", "affirm"],
  },
  // Estratega: ojos amarillos de corte recto; piensa y sopesa antes de decidir.
  estratega: {
    eyeColor: "#ffba08",
    roundness: 45,
    sharpEyes: true,
    antenna: true,
    idleGaze: false,
    expressions: ["think", "ponder"],
  },
  // Pedagógica: redondeada, ojos azul claro; guiña y asiente para explicar.
  pedagogica: {
    eyeColor: "#cfe6f5",
    roundness: 70,
    sharpEyes: false,
    antenna: true,
    idleGaze: true,
    expressions: ["wink", "affirm"],
  },
  // Conciliadora: muy redondeada; saluda con una reverencia y sonríe.
  conciliadora: {
    eyeColor: "#ffffff",
    roundness: 90,
    sharpEyes: false,
    antenna: true,
    idleGaze: true,
    expressions: ["bow", "success"],
  },
};
