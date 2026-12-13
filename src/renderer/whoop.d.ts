import type { WhoopBridge } from "../shared/bridge";

declare global {
  interface Window {
    whoop?: WhoopBridge;
  }
}

export {};
