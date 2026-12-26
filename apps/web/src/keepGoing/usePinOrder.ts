import type { Ref } from "react";
import { ApiFailure } from "../api.ts";
import { useToast } from "../components/ui/Toast.tsx";
import { useDragOrder } from "../hooks/useDragOrder.ts";
import { type Pin, reorderPins } from "./pins.ts";

/** Lets a list of the pins be dragged into another order, which is saved for the person. */
export function usePinOrder(pins: readonly Pin[]): Ref<HTMLUListElement> {
  const toast = useToast();
  return useDragOrder(
    pins.map((p) => p.path),
    (paths) =>
      void reorderPins(paths).catch((err: unknown) =>
        toast({
          message: `Could not save the new order: ${err instanceof ApiFailure ? err.message : "something went wrong."}`,
        }),
      ),
  );
}
