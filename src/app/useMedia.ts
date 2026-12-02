"use client";

// Consultas de medios como estado de React (se actualizan si cambian, p. ej. al girar el móvil).
import { useSyncExternalStore } from "react";

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false, // en el servidor
  );
}

/** El sistema pide reducir el movimiento (Configuración → Accesibilidad → Efectos de animación). */
export const useReducedMotion = () => useMediaQuery("(prefers-reduced-motion: reduce)");

/** Pantalla estrecha (móvil): avatares más pequeños. */
export const useNarrow = () => useMediaQuery("(max-width: 600px)");
