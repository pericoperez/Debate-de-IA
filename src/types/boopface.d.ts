// Declara el Web Component <boop-face> (paquete boopface) para JSX/TypeScript.
import type { BoopFace } from "boopface";
import type { DetailedHTMLProps, HTMLAttributes } from "react";

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "boop-face": DetailedHTMLProps<HTMLAttributes<BoopFace>, BoopFace> & {
        size?: number | string;
        view?: "2d" | "3d";
        "eye-color"?: string;
        "auto-sleep"?: number | string;
        motion?: "auto" | "reduce" | "full";
        "idle-gaze"?: "true" | "false";
        petting?: "true" | "false";
        "antenna-drag"?: "true" | "false";
        "eye-style"?: "sharp";
        antenna?: "false";
        skin?: string;
        "wake-on"?: "activity" | "interaction" | "manual";
      };
    }
  }
}
