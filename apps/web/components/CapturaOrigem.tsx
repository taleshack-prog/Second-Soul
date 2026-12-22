"use client";

import { useEffect } from "react";
import { capturarOrigem } from "@/lib/origem";

/** Anota o canal da primeira visita, em qualquer página (ver lib/origem.ts). */
export default function CapturaOrigem() {
  useEffect(() => {
    capturarOrigem();
  }, []);
  return null;
}
