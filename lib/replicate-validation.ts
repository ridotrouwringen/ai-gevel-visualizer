import type { MaskShape } from "@/types/visualizer";

export type GenerationSelection = Pick<
  MaskShape,
  "id" | "sequenceNumber" | "type" | "coordinates" | "rasterMasks" | "productType" | "systemColor" | "fabricColor" | "recessDepthMm"
>;

export function generationInputError(image: unknown, selections: unknown): string | null {
  if (typeof image !== "string" || !Array.isArray(selections) || selections.length === 0) {
    return "Geen afbeelding of selecties gevonden.";
  }

  if(selections.some(value=>value?.recessDepthMm!==undefined &&
    (typeof value.recessDepthMm!=="number"||!Number.isFinite(value.recessDepthMm)||value.recessDepthMm<0||value.recessDepthMm>500))){
    return "Een schatting van de neggediepte moet tussen 0 en 50 cm liggen.";
  }
  const invalid = selections.find((selection) => {
    if (!selection || typeof selection !== "object") return true;
    const value = selection as GenerationSelection;
    if (!value.productType || !value.systemColor) return true;
    if (value.type === "LINE") return value.coordinates?.length !== 2;
    return !Array.isArray(value.rasterMasks) || value.rasterMasks.length === 0;
  });

  return invalid ? "Een of meer selecties bevatten geen geldige montagegeometrie." : null;
}
