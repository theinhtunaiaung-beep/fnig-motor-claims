import rawBinder2Estimates from "./binder2Estimates.json";
import { ActualWorkshopEstimate } from "../types/claims";

export const DEFAULT_ACTUAL_ESTIMATES: ActualWorkshopEstimate[] =
  rawBinder2Estimates as ActualWorkshopEstimate[];
